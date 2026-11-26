import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const JORNADA_POLL_MS = 60_000;
const ALERT_LIMIT = 256;
const SCOPE_LIMIT = 16;
const TOKEN = /^pnxn_[a-f0-9]{16}_[A-Za-z0-9_-]{43}$/i;
const HEX = /^[a-f0-9]{64}$/;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const ALERT_TEXT = {
    shiny_trace: (name) => name ? `Rastro shiny de ${name} encontrado na Jornada.` : 'Rastro shiny encontrado na Jornada.',
    shiny_catch: (name) => name ? `${name} shiny foi capturado na Jornada.` : 'Um shiny foi capturado na Jornada.',
    no_balls: () => 'Acabaram as Pokébolas da caça automática.',
    no_potions: () => 'Acabaram as poções da equipe.',
    fainted: (name) => name ? `${name} desmaiou na Jornada.` : 'Um Pokémon desmaiou na Jornada.'
};
const digest = (value) => createHash('sha256').update(value).digest('hex');
const integer = (value) => Number.isSafeInteger(value) && value >= 0;

function originOf(value, allowLoopback) {
    if (typeof value !== 'string' || value.length > 350) return null;
    try {
        const url = new URL(value.trim());
        if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
        if (url.protocol === 'https:' || (allowLoopback && url.protocol === 'http:' && LOOPBACK.has(url.hostname))) return url.origin;
    } catch { /* origem inválida */ }
    return null;
}

function configFrom(value, allowLoopback) {
    const origin = originOf(value?.origin, allowLoopback);
    const token = typeof value?.token === 'string' ? value.token.trim() : '';
    return origin && TOKEN.test(token) ? { origin, token } : null;
}

function safeText(value, token, max) {
    if (typeof value !== 'string') return '';
    return value.replaceAll(token, '').replace(/pnxn_[A-Za-z0-9_-]{16,150}/g, '')
        .replace(/[\r\n\t]/g, ' ').trim().slice(0, max);
}

function normalizeDto(value, token) {
    if (!value || value.ok !== true || typeof value.vinculo !== 'string' || !value.vinculo || value.vinculo.length > 256
        || !(value.version == null || integer(value.version)) || !(value.lastSettledAt == null || integer(value.lastSettledAt))) return null;
    const snapshot = { version: value.version ?? null, lastSettledAt: value.lastSettledAt ?? null, idle: null };
    if (value.idle === null) return { scope: value.vinculo, snapshot, alerts: [] };
    const idle = value.idle;
    if (!idle || typeof idle.active !== 'boolean' || typeof idle.huntName !== 'string' || !Array.isArray(idle.alerts)) return null;
    for (const key of ['rounds', 'catches', 'shinies', 'coins', 'xp']) {
        if (!integer(idle[key])) return null;
    }
    snapshot.idle = {
        active: idle.active, huntName: safeText(idle.huntName, token, 80), rounds: idle.rounds,
        catches: idle.catches, shinies: idle.shinies, coins: idle.coins, xp: idle.xp,
        startedAt: integer(idle.startedAt) ? idle.startedAt : null,
        stopReason: safeText(idle.stopReason, token, 48)
    };
    const alerts = [];
    for (const item of idle.alerts.slice(-ALERT_LIMIT)) {
        if (typeof item?.id !== 'string' || !item.id || item.id.length > 256 || !Object.hasOwn(ALERT_TEXT, item.type)) continue;
        alerts.push({ id: digest(item.id), type: item.type, text: ALERT_TEXT[item.type](safeText(item.name, token, 80)) });
    }
    return { scope: value.vinculo, snapshot, alerts };
}

export function createJornadaStorage({ directory, safeStorage }) {
    const linkPath = join(directory, 'nexo-jornada-vinculo.enc');
    const seenPath = join(directory, 'nexo-jornada-alertas.json');
    const atomicWrite = (file, bytes) => {
        mkdirSync(directory, { recursive: true });
        const temporary = file + '.tmp';
        try {
            writeFileSync(temporary, bytes, { mode: 0o600 });
            renameSync(temporary, file);
        } finally {
            rmSync(temporary, { force: true });
        }
    };
    const canEncrypt = () => safeStorage?.isEncryptionAvailable?.() === true
        && !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend?.());
    return {
        readLink() {
            try {
                if (canEncrypt()) return JSON.parse(safeStorage.decryptString(readFileSync(linkPath)));
            } catch { /* vínculo local indisponível */ }
            return null;
        },
        writeLink(connection) {
            try {
                if (!canEncrypt()) return false;
                atomicWrite(linkPath, safeStorage.encryptString(JSON.stringify(connection)));
                return true;
            } catch { return false; }
        },
        clearLink() {
            try {
                rmSync(linkPath, { force: true });
                return true;
            } catch { return false; }
        },
        readCursors() {
            try {
                const rows = JSON.parse(readFileSync(seenPath, 'utf8'));
                if (Array.isArray(rows)) {
                    return rows.slice(-SCOPE_LIMIT).filter((row) => Array.isArray(row) && HEX.test(row[0]) && Array.isArray(row[1]))
                        .map(([scope, ids]) => [scope, ids.slice(-ALERT_LIMIT).filter((id) => typeof id === 'string' && HEX.test(id))]);
                }
            } catch { /* sem cursor gravado */ }
            return [];
        },
        writeCursors(rows) {
            try { atomicWrite(seenPath, JSON.stringify(rows)); } catch { /* cursor permanece em memória */ }
        }
    };
}

export function createJornadaPilot({
    storage, fetchImpl = globalThis.fetch, allowLoopback = false, onState = () => {}, onAlert = () => {}
}) {
    const seen = new Map(storage.readCursors().map(([scope, ids]) => [scope, new Set(ids)]));
    let current = null;
    let pending = null;
    let closed = false;
    let state = { revision: 0, status: 'desvinculado', origin: null, stored: false, snapshot: null };

    const publish = (patch) => {
        state = { ...state, ...patch, revision: state.revision + 1 };
        onState(state);
        return state;
    };
    const stop = () => {
        current = null;
        pending?.controller.abort();
        pending = null;
    };

    function receive(received, connection) {
        const key = digest(JSON.stringify([connection.origin, received.scope]));
        if (connection.scope && connection.scope !== key) return publish({ status: 'resposta-invalida' });
        if (integer(state.snapshot?.version) && integer(received.snapshot.version)
            && received.snapshot.version < state.snapshot.version) return state;
        const known = seen.get(key);
        const baseline = connection.baseline || !known;
        const next = known ?? new Set();
        const fresh = received.alerts.filter(({ id }) => {
            if (next.has(id)) return false;
            next.add(id);
            return true;
        });
        seen.delete(key);
        seen.set(key, new Set([...next].slice(-ALERT_LIMIT)));
        if (seen.size > SCOPE_LIMIT) seen.delete(seen.keys().next().value);
        if (fresh.length || !known) storage.writeCursors([...seen].map(([scope, ids]) => [scope, [...ids]]));
        connection.scope = key;
        connection.baseline = false;
        if (!connection.validated) {
            connection.stored = storage.writeLink({ origin: connection.origin, token: connection.token });
            connection.validated = true;
        }
        const updated = publish({ status: 'conectado', snapshot: received.snapshot, stored: connection.stored });
        if (!baseline) {
            for (const { type, text } of fresh) {
                if (current !== connection) break;
                onAlert({ type, text });
            }
        }
        return updated;
    }

    function refresh() {
        if (!current || closed) return Promise.resolve(state);
        if (pending) return pending.promise;

        const connection = current;
        const controller = new AbortController();
        const url = connection.origin + '/api/nexo/jornada';
        const request = { controller };
        pending = request;
        request.promise = Promise.resolve().then(async () => {
            if (current !== connection) return state;
            const response = await fetchImpl(url, {
                method: 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + connection.token },
                credentials: 'omit', redirect: 'error', cache: 'no-store',
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
            });
            if (current !== connection) return state;
            if ([401, 403].includes(response.status)) {
                stop();
                const cleared = storage.clearLink();
                return publish({ status: cleared ? 'credencial-invalida' : 'falha-store', stored: false, snapshot: null });
            }
            if (!response.ok || response.redirected || (response.url && response.url !== url)) {
                return publish({ status: 'indisponivel' });
            }
            const dto = normalizeDto(await response.json(), connection.token);
            if (current !== connection) return state;
            return dto ? receive(dto, connection) : publish({ status: 'resposta-invalida' });
        }).catch(() => current === connection ? publish({ status: 'indisponivel' }) : state)
            .finally(() => { if (pending === request) pending = null; });
        return request.promise;
    }

    function connect(input) {
        if (closed) return Promise.resolve(state);
        const connection = configFrom(input, allowLoopback);
        if (!connection) return Promise.resolve({ ...state, inputInvalid: true });
        stop();
        if (!storage.clearLink()) return Promise.resolve(publish({ status: 'falha-store', snapshot: null, stored: false }));
        current = { ...connection, baseline: true, validated: false, stored: false };
        publish({ status: 'conectando', origin: connection.origin, stored: false, snapshot: null });
        return refresh();
    }

    function unlink() {
        if (closed) return state;
        stop();
        const cleared = storage.clearLink();
        return publish({ status: cleared ? 'desvinculado' : 'falha-store', origin: null, stored: false, snapshot: null });
    }

    function restore() {
        if (closed || current) return Promise.resolve(state);
        const connection = configFrom(storage.readLink(), allowLoopback);
        if (!connection) return Promise.resolve(state);
        current = { ...connection, baseline: false, validated: true, stored: true };
        publish({ status: 'conectando', origin: connection.origin, stored: true, snapshot: null });
        return refresh();
    }

    return {
        get: () => state, connect, unlink, restore, refresh,
        close() { closed = true; stop(); }
    };
}
