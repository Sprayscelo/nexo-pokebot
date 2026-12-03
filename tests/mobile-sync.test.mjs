// Testes unitarios e de integracao para qr-svg, mobile-sync e mobile-daemon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { generateQrMatrix, renderQrSvg } from '../src/headless/qr-svg.mjs';
import {
    buildHeadlessTarGz,
    createMobileSyncServer,
    exportSyncBundle,
    importSyncBundle,
    listLanIpv4Addresses,
} from '../src/headless/mobile-sync.mjs';
import { parseMobileDaemonArgs, pullFromSavedPeerOnBoot } from '../src/headless/mobile-daemon.mjs';

function createMockController(accountId, {
    nick = null,
    token = null,
    provedor = 'pokeidle',
    dispositivo = 'dev-1',
    twitchToken = '',
    twitchDeviceId = '',
    kickToken = '',
    status = 'disconnected',
    config = {},
    events = [],
    label = `acc${accountId}`,
} = {}) {
    let sess = nick && token ? { nick, token, provedor, dispositivo } : null;
    let live = { twitchToken, twitchDeviceId, kickToken };
    let cfg = { caidosEnabled: true, targetBalls: 50, targetHuntSlug: null, ...config };
    let st = status;
    const actionLog = [];

    return {
        get actionLog() { return actionLog; },
        getRawSession: () => (sess ? { ...sess } : null),
        getLiveCredentials: () => ({ ...live }),
        getHunts: () => [{ slug: 'kanto-1', nome: 'Rota 1', nivel: 5 }],
        getSnapshot: ({ includeHunts = false } = {}) => ({
            version: '1.0.26',
            status: st,
            trainer: {
                nick: sess?.nick || '-',
                level: 42,
                gold: 12500,
                huntSlug: cfg.targetHuntSlug || 'kanto-1',
                huntName: cfg.targetHuntSlug || 'Rota 1',
            },
            config: {
                ...cfg,
                liveTwitchToken: live.twitchToken,
                liveKickToken: live.kickToken,
            },
            hunts: includeHunts ? [{ slug: 'kanto-1', nome: 'Rota 1', nivel: 5 }] : undefined,
        }),
        updateConfig: (patch = {}) => {
            cfg = { ...cfg, ...patch };
            events.push(`${label}:updateConfig`);
        },
        importSession: (input) => {
            if (!input?.token || !input?.nick) return { ok: false, error: 'Sessao invalida' };
            sess = {
                nick: input.nick,
                token: input.token,
                provedor: input.provedor || null,
                dispositivo: input.dispositivo || null,
            };
            events.push(`${label}:importSession`);
            return { ok: true, nick: sess.nick };
        },
        importLiveTokens: (input = {}) => {
            if (!input.twitchToken && !input.kickToken) return { ok: false, error: 'Sem tokens' };
            if (input.twitchToken) live.twitchToken = input.twitchToken;
            if (input.twitchDeviceId) live.twitchDeviceId = input.twitchDeviceId;
            if (input.kickToken) live.kickToken = input.kickToken;
            events.push(`${label}:importLiveTokens`);
            return { ok: true };
        },
        pause: () => {
            st = 'paused';
            events.push(`${label}:pause`);
        },
        reconnect: () => {
            st = 'connected';
            events.push(`${label}:reconnect`);
            return true;
        },
        start: () => {
            st = 'connected';
            events.push(`${label}:start`);
            return true;
        },
        setHunt: (slug) => {
            if (!slug) return false;
            cfg.targetHuntSlug = slug;
            actionLog.push({ type: 'set-hunt', slug });
            return true;
        },
        refreshVoteStatus: async () => {
            actionLog.push({ type: 'refresh-vote' });
        },
        startLogin: (provider, opts) => {
            actionLog.push({ type: 'startLogin', provider, opts });
            return Boolean(provider);
        },
        triggerAction: (name, payload) => {
            actionLog.push({ type: 'trigger', name, payload });
            return ['go-center', 'cancel-pending-hunt', 'restock', 'pass', 'prey', 'heal', 'run-lives', 'refresh-lives', 'reset-stats', 'refresh-topcatch'].includes(name);
        },
    };
}

test('qr-svg: gera matrizes ISO 18004 validas de versao 1 a 10 e SVG limpo', () => {
    // Versao 1 (<= 17 bytes) -> 21x21
    const m1 = generateQrMatrix('http://10.0.0.1');
    assert.equal(m1.length, 21);
    assert.equal(m1[0].length, 21);
    // Modulo escuro obrigatorio em (4*V + 9, 8) = (13, 8)
    assert.equal(m1[13][8], true);
    // Finder top-left 7x7 e separador branco
    for (let i = 0; i < 7; i++) {
        assert.equal(m1[0][i], true);
        assert.equal(m1[6][i], true);
        assert.equal(m1[i][0], true);
        assert.equal(m1[i][6], true);
    }
    assert.equal(m1[7][7], false);
    assert.equal(m1[3][3], true);
    // Timing pattern (linha 6)
    assert.equal(m1[6][8], true);
    assert.equal(m1[6][9], false);
    assert.equal(m1[6][10], true);

    // Versao 7+ (>= 135 bytes) -> testa version info e payload maior ate ~271 bytes
    const longUrl = `http://192.168.100.254:17899/?pair=${'a'.repeat(210)}`;
    const m10 = generateQrMatrix(longUrl);
    assert.ok(m10.length >= 45 && m10.length <= 57);
    assert.equal(m10.length, m10[0].length);

    // UTF-8 multi-byte e limites
    const utf8Matrix = generateQrMatrix('Olá Pokémon! 🎮');
    assert.ok(utf8Matrix.length >= 21);
    assert.throws(() => generateQrMatrix(''), /vazio/i);
    assert.throws(() => generateQrMatrix('x'.repeat(272)), /capacidade/i);

    const svg = renderQrSvg('http://192.168.1.50:17899/?pair=abc123', {
        size: 240,
        margin: 3,
        fg: '#112233',
        bg: '#fefefe',
    });
    assert.match(svg, /^<svg[^>]*width="240" height="240"/);
    assert.match(svg, /fill="#fefefe"/);
    assert.match(svg, /fill="#112233"/);
    assert.match(svg, /<\/svg>$/);
});

test('listLanIpv4Addresses: ordena RFC1918 (192.168, 10, 172.16-31) antes de IPs externos', () => {
    const mockIfaces = {
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        v6: [{ address: 'fe80::1', family: 'IPv6', internal: false }],
        wan: [{ address: '203.0.113.5', family: 'IPv4', internal: false }],
        docker: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
        vpn: [{ address: '10.8.0.2', family: 'IPv4', internal: false }],
        wifi: [
            { address: '192.168.1.44', family: 'IPv4', internal: false },
            { address: '192.168.1.44', family: 'IPv4', internal: false },
        ],
        linkLocal: [{ address: '169.254.10.2', family: 'IPv4', internal: false }],
    };
    assert.deepEqual(listLanIpv4Addresses(mockIfaces), [
        '192.168.1.44',
        '10.8.0.2',
        '172.17.0.1',
        '203.0.113.5',
        '169.254.10.2',
    ]);
});

test('exportSyncBundle e importSyncBundle preservam sessao PokeIdle, tokens Twitch/Kick e config segura', () => {
    const srcEvents = [];
    const srcMap = new Map([
        [1, createMockController(1, {
            nick: 'Red',
            token: 'jwt-red',
            provedor: 'google',
            dispositivo: 'pc-1',
            twitchToken: 'tw-secret',
            twitchDeviceId: 'tw-dev',
            kickToken: 'kk-secret',
            status: 'connected',
            config: { targetBalls: 120, targetHuntSlug: 'unova-1' },
            events: srcEvents,
        })],
    ]);

    const bundle = exportSyncBundle(srcMap, { source: 'pc' });
    assert.equal(bundle.schema, 'nexo-sync-v1');
    assert.equal(bundle.source, 'pc');
    assert.equal(bundle.accounts[1].session.nick, 'Red');
    assert.equal(bundle.accounts[1].session.token, 'jwt-red');
    assert.equal(bundle.accounts[1].liveCredentials.twitchToken, 'tw-secret');
    assert.equal(bundle.accounts[1].liveCredentials.twitchDeviceId, 'tw-dev');
    assert.equal(bundle.accounts[1].liveCredentials.kickToken, 'kk-secret');
    assert.equal(bundle.accounts[1].wasRunning, true);
    assert.equal(bundle.accounts[1].config.targetBalls, 120);
    assert.equal(bundle.accounts[1].config.liveTwitchToken, undefined);
    assert.equal(bundle.accounts[1].config.liveKickToken, undefined);

    const dstEvents = [];
    const dstCtrl = createMockController(1, { events: dstEvents, label: 'mob1' });
    const dstMap = new Map([[1, dstCtrl]]);

    const invalid = importSyncBundle(dstMap, { schema: 'wrong' });
    assert.equal(invalid.ok, false);

    const res = importSyncBundle(dstMap, bundle, { overwriteConfig: true, autoStart: true });
    assert.equal(res.ok, true);
    assert.deepEqual(res.imported, [1]);
    assert.deepEqual(res.started, [1]);
    assert.deepEqual(dstCtrl.getRawSession(), {
        nick: 'Red',
        token: 'jwt-red',
        provedor: 'google',
        dispositivo: 'pc-1',
    });
    assert.deepEqual(dstCtrl.getLiveCredentials(), {
        twitchToken: 'tw-secret',
        twitchDeviceId: 'tw-dev',
        kickToken: 'kk-secret',
    });
    assert.equal(dstCtrl.getSnapshot().config.targetBalls, 120);
    assert.equal(dstCtrl.getSnapshot().status, 'connected');
});

test('mobile-sync auth: loopback local-token, pairCode single-use, rate limit 429 e snapshots/action', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-sync-auth-'));
    const events = [];
    const ctrl1 = createMockController(1, {
        nick: 'Ash',
        token: 'tok-ash',
        status: 'connected',
        events,
        label: 'c1',
    });
    const controllers = new Map([[1, ctrl1]]);

    const srv = await createMobileSyncServer({
        getControllers: () => controllers,
        role: 'mobile',
        host: '127.0.0.1',
        port: 0,
        dataRoot: dir,
        deviceName: 'CelularTeste',
    });

    try {
        const base = srv.url;

        // /api/info e manifesto PWA publicos
        const info = await fetch(`${base}/api/info`).then((r) => r.json());
        assert.equal(info.ok, true);
        assert.equal(info.role, 'mobile');
        assert.equal(info.deviceName, 'CelularTeste');

        const manifestRes = await fetch(`${base}/manifest.webmanifest`);
        assert.equal(manifestRes.status, 200);
        const manifest = await manifestRes.json();
        assert.equal(manifest.display, 'standalone');

        const swRes = await fetch(`${base}/sw.js`);
        assert.equal(swRes.status, 200);
        const swText = await swRes.text();
        assert.match(swText, /nexo-mobile-v1/);

        // /api/local-token funciona em loopback sem X-Forwarded-For e rejeita com header suspeito ou host LAN
        const localOk = await fetch(`${base}/api/local-token`).then((r) => r.json());
        assert.equal(localOk.ok, true);
        assert.ok(localOk.token);

        const rejectedForwarded = await fetch(`${base}/api/local-token`, {
            headers: { 'X-Forwarded-For': '192.168.1.99' },
        });
        assert.equal(rejectedForwarded.status, 403);

        // Sem token -> 401
        const unauth = await fetch(`${base}/api/snapshots`);
        assert.equal(unauth.status, 401);

        // Pair com pairCode single-use
        const pairing = srv.getPairingInfo();
        assert.match(pairing.pin, /^\d{6}$/);
        assert.match(pairing.qrSvg, /<svg/);

        const pair1 = await fetch(`${base}/api/pair`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pairCode: pairing.pairCode }),
        });
        assert.equal(pair1.status, 200);
        const pair1Data = await pair1.json();
        assert.equal(pair1Data.ok, true);
        assert.ok(pair1Data.token);

        // Reuso do mesmo pairCode deve falhar (single-use)
        const pairReuse = await fetch(`${base}/api/pair`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pairCode: pairing.pairCode }),
        });
        assert.equal(pairReuse.status, 401);

        // Snapshots, hunts e actions autenticados
        const snaps = await fetch(`${base}/api/snapshots`, {
            headers: { Authorization: `Bearer ${pair1Data.token}` },
        }).then((r) => r.json());
        assert.equal(snaps.ok, true);
        assert.equal(snaps.accounts[1].trainer.nick, 'Ash');
        assert.equal(snaps.accountsSummary[0].account, 1);

        const hunts = await fetch(`${base}/api/hunts?account=1`, {
            headers: { 'X-Nexo-Token': localOk.token },
        }).then((r) => r.json());
        assert.equal(hunts.ok, true);
        assert.equal(hunts.hunts[0].slug, 'kanto-1');

        const actHunt = await fetch(`${base}/api/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pair1Data.token}` },
            body: JSON.stringify({ account: 1, action: 'set-hunt', slug: 'johto-5' }),
        }).then((r) => r.json());
        assert.equal(actHunt.ok, true);
        assert.equal(actHunt.snapshot.trainer.huntSlug, 'johto-5');

        const actPause = await fetch(`${base}/api/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pair1Data.token}` },
            body: JSON.stringify({ account: 1, action: 'pause' }),
        }).then((r) => r.json());
        assert.equal(actPause.ok, true);
        assert.equal(actPause.snapshot.status, 'paused');

        const actUnknown = await fetch(`${base}/api/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pair1Data.token}` },
            body: JSON.stringify({ account: 1, action: 'acao-inexistente' }),
        });
        assert.equal(actUnknown.status, 400);

        // Rate limit: ja houve 1 falha (pairReuse); mais 4 falhas -> 5 falhas -> 6a tentativa retorna 429
        for (let i = 0; i < 4; i++) {
            const failRes = await fetch(`${base}/api/pair`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pin: '000000' }),
            });
            assert.equal(failRes.status, 401);
        }
        const lockedRes = await fetch(`${base}/api/pair`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pin: pairing.pin }),
        });
        assert.equal(lockedRes.status, 429);
    } finally {
        await srv.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('handoff PC <-> Celular pausa a origem ANTES de reconectar o destino (sem erro 4001)', async () => {
    const pcDir = mkdtempSync(join(tmpdir(), 'nexo-handoff-pc-'));
    const mobDir = mkdtempSync(join(tmpdir(), 'nexo-handoff-mob-'));
    const events = [];

    const pcCtrl1 = createMockController(1, {
        nick: 'Misty',
        token: 'jwt-misty',
        twitchToken: 'tw-misty',
        kickToken: 'kk-misty',
        status: 'connected',
        config: { targetBalls: 250, targetHuntSlug: 'cerulean-cave' },
        events,
        label: 'pc1',
    });
    const mobCtrl1 = createMockController(1, {
        status: 'paused',
        events,
        label: 'mob1',
    });

    const pcServer = await createMobileSyncServer({
        getControllers: () => new Map([[1, pcCtrl1]]),
        role: 'pc',
        host: '127.0.0.1',
        port: 0,
        dataRoot: pcDir,
        deviceName: 'PC-Gamer',
    });
    const mobServer = await createMobileSyncServer({
        getControllers: () => new Map([[1, mobCtrl1]]),
        role: 'mobile',
        host: '127.0.0.1',
        port: 0,
        dataRoot: mobDir,
        deviceName: 'Pixel',
    });

    try {
        const mobLocal = await fetch(`${mobServer.url}/api/local-token`).then((r) => r.json());
        const mobHeaders = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${mobLocal.token}`,
        };

        const pcPin = pcServer.getPairingInfo().pin;
        const connectRes = await fetch(`${mobServer.url}/api/peer/connect`, {
            method: 'POST',
            headers: mobHeaders,
            body: JSON.stringify({ url: pcServer.url, pin: pcPin }),
        }).then((r) => r.json());
        assert.equal(connectRes.ok, true);
        assert.equal(connectRes.peer.deviceName, 'PC-Gamer');
        assert.equal(existsSync(join(mobDir, '.pokebot-mobile-peer.json')), true);

        const peerStatus = await fetch(`${mobServer.url}/api/peer/status`, {
            headers: { Authorization: `Bearer ${mobLocal.token}` },
        }).then((r) => r.json());
        assert.equal(peerStatus.configured, true);
        assert.equal(peerStatus.online, true);
        assert.equal(peerStatus.pcAccounts[0].nick, 'Misty');

        // 1) Pull do PC para o Celular
        events.length = 0;
        const pullRes = await fetch(`${mobServer.url}/api/peer/pull-from-pc`, {
            method: 'POST',
            headers: mobHeaders,
            body: JSON.stringify({ handoff: true }),
        }).then((r) => r.json());
        assert.equal(pullRes.ok, true);
        assert.deepEqual(pullRes.pausedRemote, [1]);
        assert.deepEqual(pullRes.started, [1]);
        assert.equal(pcCtrl1.getSnapshot().status, 'paused');
        assert.equal(mobCtrl1.getSnapshot().status, 'connected');
        assert.equal(mobCtrl1.getRawSession().token, 'jwt-misty');
        assert.equal(mobCtrl1.getLiveCredentials().twitchToken, 'tw-misty');
        assert.equal(mobCtrl1.getSnapshot().config.targetBalls, 250);

        const pcPauseIdx = events.indexOf('pc1:pause');
        const mobReconIdx = events.indexOf('mob1:reconnect');
        assert.ok(pcPauseIdx !== -1 && mobReconIdx !== -1);
        assert.ok(pcPauseIdx < mobReconIdx, `Esperava pc1:pause antes de mob1:reconnect, obtido: ${events.join(' -> ')}`);

        // Atualiza config no celular antes de devolver ao PC
        mobCtrl1.updateConfig({ targetBalls: 300 });

        // 2) Push do Celular de volta para o PC
        events.length = 0;
        const pushRes = await fetch(`${mobServer.url}/api/peer/push-to-pc`, {
            method: 'POST',
            headers: mobHeaders,
            body: JSON.stringify({ handoff: true }),
        }).then((r) => r.json());
        assert.equal(pushRes.ok, true);
        assert.deepEqual(pushRes.pausedLocal, [1]);
        assert.deepEqual(pushRes.remote.started, [1]);
        assert.equal(mobCtrl1.getSnapshot().status, 'paused');
        assert.equal(pcCtrl1.getSnapshot().status, 'connected');
        assert.equal(pcCtrl1.getSnapshot().config.targetBalls, 300);

        const mobPauseIdx = events.indexOf('mob1:pause');
        const pcReconIdx = events.indexOf('pc1:reconnect');
        assert.ok(mobPauseIdx !== -1 && pcReconIdx !== -1);
        assert.ok(mobPauseIdx < pcReconIdx, `Esperava mob1:pause antes de pc1:reconnect, obtido: ${events.join(' -> ')}`);
    } finally {
        await mobServer.close();
        await pcServer.close();
        rmSync(pcDir, { recursive: true, force: true });
        rmSync(mobDir, { recursive: true, force: true });
    }
});

test('parseMobileDaemonArgs interpreta flags CLI corretamente', () => {
    const parsed = parseMobileDaemonArgs(
        ['--no-autostart', '--port', '18000', '--host', '127.0.0.1', '--data-dir', './tmp-data'],
        {},
    );
    assert.equal(parsed.autoStart, false);
    assert.equal(parsed.port, 18000);
    assert.equal(parsed.explicitPort, true);
    assert.equal(parsed.host, '127.0.0.1');
    assert.ok(parsed.dataDir.endsWith('tmp-data'));

    const defaults = parseMobileDaemonArgs([], { NEXO_MOBILE_PORT: '19001', NEXO_MOBILE_HOST: '0.0.0.0' });
    assert.equal(defaults.autoStart, true);
    assert.equal(defaults.port, 19001);
    assert.equal(defaults.explicitPort, false);
    assert.equal(defaults.host, '0.0.0.0');
    assert.equal(defaults.dataDir, null);
    assert.equal(defaults.pullOnBoot, false);
    assert.equal(defaults.pausePcOnPull, true);

    const pullFlags = parseMobileDaemonArgs(['--pull-on-boot', '--no-pause-pc'], {});
    assert.equal(pullFlags.pullOnBoot, true);
    assert.equal(pullFlags.pausePcOnPull, false);
});

function parseTarEntries(tarBuf) {
    const entries = [];
    let offset = 0;
    while (offset + 512 <= tarBuf.length) {
        const hdr = tarBuf.subarray(offset, offset + 512);
        if (hdr.every((b) => b === 0)) break;
        const rawName = hdr.subarray(0, 100).toString('utf8');
        const name = rawName.split('\0')[0];
        const sizeOctal = hdr.subarray(124, 136).toString('utf8').split('\0')[0].trim();
        const size = parseInt(sizeOctal || '0', 8) || 0;
        const dataStart = offset + 512;
        const data = tarBuf.subarray(dataStart, dataStart + size);
        entries.push({ name, size, data });
        const padded = Math.ceil(size / 512) * 512;
        offset = dataStart + padded;
    }
    return entries;
}

test('buildHeadlessTarGz empacota apenas runtime leve sem dados pessoais ou Electron', () => {
    const tgz = buildHeadlessTarGz();
    assert.ok(Buffer.isBuffer(tgz) && tgz.length > 1024);

    const tarBuf = gunzipSync(tgz);
    const entries = parseTarEntries(tarBuf);
    const names = entries.map((e) => e.name);

    assert.ok(names.includes('nexo-pokebot/package.json'));
    assert.ok(names.includes('nexo-pokebot/src/headless/mobile-daemon.mjs'));
    assert.ok(names.includes('nexo-pokebot/scripts/termux-start.sh'));
    assert.ok(names.some((n) => n.startsWith('nexo-pokebot/src/modules/')));

    for (const name of names) {
        assert.equal(name.includes('.pokebot-'), false, `Dado pessoal vazou no tar: ${name}`);
        assert.equal(name.includes('electron'), false, `Electron vazou no tar: ${name}`);
        assert.equal(name.includes('.git'), false, `.git vazou no tar: ${name}`);
    }

    const startSh = entries.find((e) => e.name === 'nexo-pokebot/scripts/termux-start.sh');
    assert.equal(startSh.data.toString('utf8').includes('\r\n'), false);
});

test('endpoints LAN /celular, /s/:code e /api/setup/bundle.tar.gz validam codigo, token e rate-limit', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nexo-setup-test-'));
    const server = await createMobileSyncServer({
        role: 'pc',
        host: '127.0.0.1',
        port: 0,
        dataRoot: tempDir,
        getControllers: new Map([[1, createMockController(1)]]),
    });

    try {
        const pairing = server.getPairingInfo();
        const base = pairing.localUrl;
        assert.ok(pairing.setupCode);
        assert.ok(pairing.setupUrl.endsWith(`/celular?code=${pairing.setupCode}`));
        assert.ok(pairing.setupCommand.includes(`/s/${pairing.setupCode} | bash`));
        assert.ok(pairing.qrSvg.startsWith('<svg'));

        const validPage = await fetch(`${base}/celular?code=${pairing.setupCode}`);
        assert.equal(validPage.status, 200);
        const validHtml = await validPage.text();
        assert.ok(validHtml.includes(`/s/${pairing.setupCode} | bash`));
        assert.ok(validHtml.includes(`/?pair=${pairing.pairCode}`));

        const noCodePage = await fetch(`${base}/celular`);
        assert.equal(noCodePage.status, 200);
        const noCodeHtml = await noCodePage.text();
        assert.ok(noCodeHtml.includes('Codigo expirado ou ausente'));
        assert.equal(noCodeHtml.includes(`/s/${pairing.setupCode}`), false);

        const wrongCodePage = await fetch(`${base}/celular?code=errado123`);
        assert.equal(wrongCodePage.status, 200);
        assert.ok((await wrongCodePage.text()).includes('Codigo expirado ou ausente'));

        const unauthBundle = await fetch(`${base}/api/setup/bundle.tar.gz`);
        assert.equal(unauthBundle.status, 401);

        const scriptResp = await fetch(`${base}/s/${pairing.setupCode}`);
        assert.equal(scriptResp.status, 200);
        const scriptText = await scriptResp.text();
        assert.ok(scriptText.includes('/api/setup/bundle.tar.gz'));
        assert.ok(scriptText.includes('--pull-on-boot'));

        const tokenMatch = scriptText.match(/NEXO_TOKEN='([a-f0-9]+)'/);
        assert.ok(tokenMatch && tokenMatch[1], 'Token Bearer emitido no script Termux');

        const authBundle = await fetch(`${base}/api/setup/bundle.tar.gz`, {
            headers: { Authorization: `Bearer ${tokenMatch[1]}` },
        });
        assert.equal(authBundle.status, 200);
        assert.equal(authBundle.headers.get('content-type'), 'application/gzip');
        const gzBuf = Buffer.from(await authBundle.arrayBuffer());
        const tarEntries = parseTarEntries(gunzipSync(gzBuf));
        assert.ok(tarEntries.some((e) => e.name === 'nexo-pokebot/package.json'));

        for (let i = 0; i < 5; i++) {
            const bad = await fetch(`${base}/s/codigo-errado`);
            assert.equal(bad.status, 401);
        }
        const locked = await fetch(`${base}/s/${pairing.setupCode}`);
        assert.equal(locked.status, 429);
    } finally {
        await server.close();
        rmSync(tempDir, { recursive: true, force: true });
    }
});

test('pullFromSavedPeerOnBoot puxa sessoes e pausa controlador no PC pareado', async () => {
    const pcTemp = mkdtempSync(join(tmpdir(), 'nexo-pc-peer-'));
    const mobileTemp = mkdtempSync(join(tmpdir(), 'nexo-mob-peer-'));
    const events = [];
    const pcCtrl = createMockController(1, {
        nick: 'AshKetchum',
        token: 'tok-pc-99',
        twitchToken: 'tw-tok',
        status: 'connected',
        config: { targetBalls: 99, targetHuntSlug: 'kanto-1' },
        events,
        label: 'pc1',
    });
    const mobileCtrl = createMockController(1, { status: 'paused', events, label: 'mob1' });

    const pcServer = await createMobileSyncServer({
        role: 'pc',
        host: '127.0.0.1',
        port: 0,
        dataRoot: pcTemp,
        getControllers: new Map([[1, pcCtrl]]),
    });

    try {
        const pairing = pcServer.getPairingInfo();
        const pairResp = await fetch(`${pairing.localUrl}/api/pair`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pin: pairing.pin, label: 'android-boot-test' }),
        });
        assert.equal(pairResp.status, 200);
        const pairData = await pairResp.json();
        assert.ok(pairData.token);

        mkdirSync(mobileTemp, { recursive: true });
        writeFileSync(
            join(mobileTemp, '.pokebot-mobile-peer.json'),
            JSON.stringify({ url: pairing.localUrl, token: pairData.token, deviceName: 'PC-Test' }),
            'utf8',
        );

        const mobileMap = new Map([[1, mobileCtrl]]);
        const result = await pullFromSavedPeerOnBoot({
            controllersMap: mobileMap,
            dataRoot: mobileTemp,
            pausePc: true,
        });

        assert.equal(result.ok, true);
        assert.deepEqual(result.imported, [1]);
        assert.equal(pcCtrl.getSnapshot().status, 'paused');
        assert.ok(events.includes('pc1:pause'));
        assert.equal(mobileCtrl.getRawSession()?.nick, 'AshKetchum');
        assert.equal(mobileCtrl.getRawSession()?.token, 'tok-pc-99');
        assert.equal(mobileCtrl.getLiveCredentials().twitchToken, 'tw-tok');
        assert.equal(mobileCtrl.getSnapshot().config.targetBalls, 99);
        assert.deepEqual(result.started, [1]);
        assert.ok(events.includes('mob1:reconnect'));
        assert.equal(mobileCtrl.getSnapshot().status, 'connected');
    } finally {
        await pcServer.close();
        rmSync(pcTemp, { recursive: true, force: true });
        rmSync(mobileTemp, { recursive: true, force: true });
    }
});

test('arquivos novos nao contem travessao (em-dash U+2014)', () => {
    const files = [
        'src/headless/qr-svg.mjs',
        'src/headless/mobile-sync.mjs',
        'src/headless/mobile-daemon.mjs',
        'scripts/termux-install.sh',
        'scripts/termux-start.sh',
        'docs/CELULAR-ANDROID.md',
        'tests/mobile-sync.test.mjs',
        'src/electron/renderer.html',
        'src/electron/renderer.js',
    ];
    for (const rel of files) {
        const content = readFileSync(rel, 'utf8');
        assert.equal(content.includes('\u2014'), false, `Em-dash encontrado em ${rel}`);
    }
});
