import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createJornadaPilot, createJornadaStorage } from '../src/electron/jornada-link.mjs';

const credentialsRoute = '/api/nexo/credenciais';
const activityRoute = '/api/nexo/jornada';
const publicDir = new URL('../src/electron/', import.meta.url);
const readSource = (file) => readFile(new URL(file, publicDir), 'utf8');
const time = Date.UTC(2026, 10, 26, 15);
const oldAlert = { id: 'painel:1', type: 'shiny_trace', name: 'Caterpie' };
const newAlert = { id: 'painel:2', type: 'no_balls' };
const initial = { active: true, huntName: 'Caterpie', cycleId: 'painel', startedAt: time,
    rounds: 6, catches: 2, shinies: 0, coins: 30, xp: 24, stopReason: null, alerts: [oldAlert] };
const updated = { ...initial, rounds: 8, coins: 40, xp: 32, alerts: [oldAlert, newAlert] };
const mockToken = 'pnxn_0123456789abcdef_' + 'M'.repeat(43);

async function exercisePanel(t, { origin, token, advance, revoke, setUnavailable }) {
    const [html, renderer, preload] = await Promise.all([
        readSource('renderer.html'), readSource('renderer.js'), readSource('preload.cjs')
    ]);
    const folder = await mkdtemp(path.join(tmpdir(), 'nexo-panel-test-'));
    t.after(() => rm(folder, { recursive: true, force: true }));

    const errors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error) => errors.push(error.type));
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://nexo-panel.example.invalid/', virtualConsole });
    t.after(() => dom.window.close());
    const { document, Event } = dom.window;
    dom.window.fetch = () => assert.fail('O renderer do Nexo não deve consultar a rede.');
    const id = (name) => document.getElementById(name);
    const dialog = id('jornadaPilot');
    // O jsdom não implementa o palco modal, mas usa o atributo open real do elemento.
    dialog.showModal ??= function () { this.setAttribute('open', ''); };
    dialog.close ??= function () {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
    };

    const responses = [];
    const ipcRenderer = new EventEmitter();
    const storage = createJornadaStorage({ directory: folder, safeStorage: { isEncryptionAvailable: () => false } });
    const pilot = createJornadaPilot({
        storage, allowLoopback: true,
        onState: (value) => ipcRenderer.emit('hub:jornada-state', {}, structuredClone(value)),
        onAlert: (value) => ipcRenderer.emit('hub:jornada-alert', {}, structuredClone(value)),
        async fetchImpl(url, options) {
            assert.equal(url, origin + activityRoute);
            const response = await fetch(url, options);
            responses.push(response.status);
            return response;
        }
    });
    t.after(() => pilot.close());
    const handlers = {
        'hub:jornada-get': () => pilot.get(),
        'hub:jornada-link': (input) => pilot.connect(input),
        'hub:jornada-refresh': () => pilot.refresh(),
        'hub:jornada-unlink': () => pilot.unlink()
    };
    const calls = new Map();
    ipcRenderer.invoke = (channel, payload) => {
        assert.ok(Object.hasOwn(handlers, channel), 'Canal fora do piloto acionado.');
        const completion = Promise.resolve(handlers[channel](payload)).then((data) => structuredClone(data));
        calls.set(channel, completion);
        return completion;
    };
    runInNewContext(preload, { require(name) {
        assert.equal(name, 'electron');
        return {
            ipcRenderer,
            contextBridge: { exposeInMainWorld(key, bridge) { dom.window[key] = bridge; } }
        };
    } });
    const boot = /\ninit\(\);\s*$/;
    assert.match(renderer, boot, 'O teste precisa substituir apenas o bootstrap geral do Hub.');
    dom.window.eval(renderer.replace(boot, '\nwireJornadaPilot();'));
    const get = async (channel) => {
        assert.ok(calls.has(channel));
        const state = await calls.get(channel);
        await Promise.resolve();
        assert.ok(!JSON.stringify(state).includes(token), 'Uma resposta IPC expôs a credencial.');
        return state;
    };
    const password = id('jornadaPilotToken');
    const noDomSecret = (exceptInput = false) => {
        assert.ok(!document.documentElement.outerHTML.includes(token), 'A credencial foi parar no HTML.');
        const inputs = [...document.querySelectorAll('input, textarea, select')];
        assert.ok(inputs.every((element) => (element === password && exceptInput) || !element.value.includes(token)),
            'A credencial aparece fora da entrada temporária.');
        const store = dom.window.localStorage;
        const stored = Array.from({ length: store.length }, (_, i) => {
            const key = store.key(i);
            return [key, store.getItem(key)];
        });
        assert.ok(!JSON.stringify(stored).includes(token), 'A credencial não deve entrar no armazenamento do renderer.');
    };

    assert.equal(dialog.open, false);
    id('btnJornadaPilot').click();
    assert.equal(dialog.open, true);
    await get('hub:jornada-get');
    assert.match(id('jornadaPilotStatus').textContent, /Sem vínculo/);
    assert.equal(id('jornadaPilotSummary').hidden, true);
    assert.equal(id('jornadaPilotRefresh').disabled, true);

    id('jornadaPilotOrigin').value = origin;
    password.value = token;
    assert.equal(password.type, 'password');
    noDomSecret(true);
    id('jornadaPilotLink').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    assert.ok(password.value === '', 'A entrada precisa limpar imediatamente ao entregar a credencial à ponte.');
    const linked = await get('hub:jornada-link');
    assert.equal(linked.status, 'conectado');
    assert.match(id('jornadaPilotStatus').textContent, /Jornada vinculada.*até fechar o app/);
    assert.equal(id('jornadaPilotSummary').hidden, false);
    assert.match(id('jornadaPilotHunt').textContent, /Em exploração.*Caterpie/);
    assert.match(id('jornadaPilotTotals').textContent, /2 capturas.*30 moedas.*24 XP.*3 min/);
    assert.match(id('jornadaPilotLast').textContent, /Último progresso/);
    assert.equal(id('toastStack').querySelectorAll('.toast-item').length, 0);
    noDomSecret();

    if (setUnavailable) {
        setUnavailable(true);
        id('jornadaPilotRefresh').click();
        const unavailable = await get('hub:jornada-refresh');
        assert.equal(unavailable.status, 'indisponivel');
        assert.equal(unavailable.origin, linked.origin);
        assert.deepEqual(unavailable.snapshot, linked.snapshot);
        assert.match(id('jornadaPilotStatus').textContent, /PokeNex indisponível/);
        assert.equal(id('jornadaPilotSummary').hidden, false);
        assert.match(id('jornadaPilotTotals').textContent, /30 moedas.*24 XP.*3 min/);
        assert.equal(id('jornadaPilotRefresh').disabled, false);
        assert.equal(id('jornadaPilotUnlink').disabled, false);
        assert.equal(id('toastStack').querySelectorAll('.toast-item').length, 0);
        setUnavailable(false);
    }

    await advance();
    id('jornadaPilotRefresh').click();
    const recovered = await get('hub:jornada-refresh');
    assert.equal(recovered.status, 'conectado');
    assert.match(id('jornadaPilotStatus').textContent, /Jornada vinculada/);
    assert.match(id('jornadaPilotTotals').textContent, /40 moedas.*32 XP.*4 min/);
    assert.match(id('toastStack').textContent, /Acabaram as Pokébolas/);
    assert.equal(id('toastStack').querySelectorAll('.toast-item').length, 1);
    id('jornadaPilotRefresh').click();
    await get('hub:jornada-refresh');
    assert.equal(id('toastStack').querySelectorAll('.toast-item').length, 1);

    await revoke();
    id('jornadaPilotRefresh').click();
    const invalid = await get('hub:jornada-refresh');
    assert.equal(invalid.status, 'credencial-invalida');
    assert.equal(invalid.snapshot, null);
    assert.match(id('jornadaPilotStatus').textContent, /Token expirado ou revogado/);
    assert.equal(id('jornadaPilotSummary').hidden, true);
    assert.equal(id('jornadaPilotTotals').textContent, '');
    assert.equal(id('jornadaPilotLast').textContent, '');
    assert.equal(id('jornadaPilotRefresh').disabled, true);
    id('jornadaPilotUnlink').click();
    await get('hub:jornada-unlink');
    assert.match(id('jornadaPilotStatus').textContent, /Sem vínculo/);
    assert.equal(id('jornadaPilotUnlink').disabled, true);

    password.value = token;
    id('jornadaPilotClose').click();
    assert.equal(dialog.open, false);
    noDomSecret();
    assert.ok(password.value === '', 'Fechar o painel precisa remover a credencial ainda não enviada.');
    assert.equal(storage.readLink(), null);
    assert.deepEqual(responses, setUnavailable ? [200, 503, 200, 200, 401] : [200, 200, 200, 401]);
    assert.deepEqual(errors, []);
    assert.equal(document.querySelectorAll('webview').length, 0);
}

test('Painel Jornada recupera de 503 sem perder vínculo e limpa após revogação', async (t) => {
    let revoked = false;
    let unavailable = false;
    let snapshot = initial;
    const server = createServer((request, response) => {
        if (request.method !== 'GET' || request.url !== activityRoute || request.headers.authorization !== 'Bearer ' + mockToken) {
            response.writeHead(404).end();
            return;
        }
        const body = { ok: true, vinculo: 'painel-local', version: snapshot === initial ? 7 : 8, lastSettledAt: time, idle: snapshot };
        const status = revoked ? 401 : unavailable ? 503 : 200;
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(status === 200 ? body : { ok: false }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    await exercisePanel(t, { origin: 'http://127.0.0.1:' + server.address().port, token: mockToken,
        advance: () => { snapshot = updated; }, revoke: () => { revoked = true; },
        setUnavailable: (value) => { unavailable = value; } });
});

const pokeNexRoot = process.env.NEXO_TEST_POKENEX_ROOT;
test('Mesmo painel e cliente consultam o servidor PokeNex real em loopback', { skip: !pokeNexRoot }, async (t) => {
    assert.ok(path.isAbsolute(pokeNexRoot), 'Use o caminho absoluto do checkout PokeNex descartável.');
    const fromPokeNex = (name) => import(pathToFileURL(path.join(pokeNexRoot, name)));
    const { withTestServer } = await fromPokeNex('test/helpers.mjs');
    const { newHuntIdleActivity } = await fromPokeNex('src/game/journey/huntIdle.js');
    await withTestServer(async ({ baseUrl, api, register, dataDir }) => {
        const account = await register('qa51-painel-local');
        const created = await api('/api/journey/start', account.token, { method: 'POST', body: { starterId: 1 } });
        assert.equal(created.status, 200);
        const file = path.join(dataDir, 'journey', account.user.id + '.json');
        const state = JSON.parse(await readFile(file, 'utf8'));
        async function setActivity(snapshot, version) {
            const { active, cycleId, startedAt, ...totals } = snapshot;
            state.version = version;
            state.huntIdle = { active, hunt: { id: 'kanto:caterpie', name: 'Caterpie' },
                activity: { ...newHuntIdleActivity(startedAt, cycleId), ...totals, alertSequence: totals.alerts.length } };
            await writeFile(file + '.fixture', JSON.stringify(state));
            await rename(file + '.fixture', file);
        }
        await setActivity(initial, 7);
        const issued = await api(credentialsRoute, account.token, { method: 'POST', body: { nome: 'Painel descartável' } });
        assert.equal(issued.status, 201);
        assert.ok(typeof issued.json?.token === 'string');
        await exercisePanel(t, {
            origin: baseUrl, token: issued.json.token, advance: () => setActivity(updated, 8),
            async revoke() {
                const revoked = await api(credentialsRoute + '/' + issued.json.credencial.id, account.token, { method: 'DELETE' });
                assert.equal(revoked.status, 200);
            }
        });
    }, { now: () => time });
});
