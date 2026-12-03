import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { cpuByType, createPerfSampler, memoryByType } from '../src/electron/perf-meter.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

test('perf-meter: memoryByType, cpuByType e wsFramesPerSec calculam metricas por processo', () => {
    const metrics = [
        { type: 'Browser', pid: 10, cpu: { percentCPUUsage: 1.5 }, memory: { workingSetSize: 1024 * 120 } },
        { type: 'GPU', pid: 11, cpu: { percentCPUUsage: 4.2 }, memory: { workingSetSize: 1024 * 250.5 } },
        { type: 'Tab', pid: 20, cpu: { percentCPUUsage: 6.1 }, memory: { workingSetSize: 1024 * 310 } },
        { type: 'Tab', pid: 30, cpu: { percentCPUUsage: 2.3 }, memory: { workingSetSize: 1024 * 290 } },
        { type: 'Tab', pid: 31, cpu: { percentCPUUsage: 1.7 }, memory: { workingSetSize: 1024 * 280 } },
    ];

    const cpu = cpuByType(metrics, { hubPid: 20 });
    assert.deepEqual(cpu, { Browser: 1.5, GPU: 4.2, Hub: 6.1, Webview: 4 });

    const mem = memoryByType(metrics, { hubPid: 20 });
    assert.deepEqual(mem, { Browser: 120, GPU: 250.5, Hub: 310, Webview: 570, Total: 1250.5 });

    let fakeNow = 10_000;
    const sampler = createPerfSampler({
        getMetrics: () => metrics,
        getHubPid: () => 20,
        now: () => fakeNow,
    });
    try {
        // Frames antigos (> 5s) devem expirar da janela móvel
        sampler.recordWsFrame();
        fakeNow += 6_000;
        for (let i = 0; i < 10; i++) {
            sampler.recordWsFrame();
            fakeNow += 100;
        }
        const snap = sampler.read();
        assert.deepEqual(snap.memory, mem);
        assert.equal(snap.wsFramesPerSec, 2);
        assert.equal(snap.values.gpuCpuPct, 4.2);
        assert.equal(snap.values.rendererCpuPct, 6.1);
    } finally {
        sampler.stop();
    }
});

test('webview-preload: filtra frames de WS ruidosos, envia comandos diretos e reduz FPS oculto', () => {
    const preloadSrc = readFileSync(join(process.cwd(), 'src', 'electron', 'webview-preload.cjs'), 'utf8');
    const hookMatch = preloadSrc.match(/const MAIN_WORLD_HOOK = `([\s\S]*?)`;/);
    assert.ok(hookMatch, 'MAIN_WORLD_HOOK deve existir em webview-preload.cjs');
    const hookCode = hookMatch[1].replace(/\\\\/g, '\\');

    const posted = [];
    const wireSent = [];
    const msgListeners = [];
    const wsListeners = new Map();
    const nativeRafCalls = [];
    const scheduledTimeouts = [];

    class FakeWS {
        constructor(url) {
            this.url = url;
            this.readyState = 1;
        }
        addEventListener(type, fn) {
            if (!wsListeners.has(type)) wsListeners.set(type, []);
            wsListeners.get(type).push(fn);
        }
        send(data) {
            wireSent.push(JSON.parse(String(data)));
        }
    }

    const sandboxWindow = {
        WebSocket: FakeWS,
        location: { hostname: 'pokeidle.io' },
        localStorage: { getItem: () => null },
        performance: { now: () => 1234 },
        requestAnimationFrame: (cb) => {
            nativeRafCalls.push(cb);
            return nativeRafCalls.length;
        },
        cancelAnimationFrame: () => {},
        addEventListener: (type, fn) => {
            if (type === 'message') msgListeners.push(fn);
        },
        postMessage: (msg) => {
            posted.push(msg);
        },
        setInterval: () => 0,
        setTimeout: (fn, delay) => {
            scheduledTimeouts.push({ fn, delay });
            return scheduledTimeouts.length;
        },
        clearTimeout: () => {},
    };
    sandboxWindow.window = sandboxWindow;
    const vmWin = runInNewContext(`${hookCode}\nwindow;`, sandboxWindow);

    new sandboxWindow.WebSocket('wss://pokeidle.io/ws');
    const onMessage = wsListeners.get('message')?.[0];
    assert.equal(typeof onMessage, 'function');

    // chat deve ser descartado na origem; estado/campo/market passam normalmente
    onMessage({ data: JSON.stringify({ t: 'chat', nick: 'Alguem', msg: 'oi' }) });
    onMessage({ data: JSON.stringify({ t: 'cosmetic', id: 9 }) });
    onMessage({ data: JSON.stringify({ t: 'estado', estado: { level: 50 } }) });
    onMessage({ data: JSON.stringify({ t: 'campo', ts: 100, mobs: [] }) });
    onMessage({ data: JSON.stringify({ t: 'market', itens: [] }) });

    const forwarded = posted.filter((p) => p?.__pbHub === 'ws-frame').map((p) => JSON.parse(p.data).t);
    assert.deepEqual(forwarded, ['estado', 'campo', 'market']);

    // Comando direto sem executeJavaScript
    for (const fn of msgListeners) {
        fn({ source: vmWin, data: { __pbHubCmd: 'send', rawJson: JSON.stringify({ t: 'ping' }) } });
    }
    assert.ok(wireSent.some((m) => m.t === 'ping'));

    // Throttle de requestAnimationFrame quando oculto
    sandboxWindow.requestAnimationFrame(() => {});
    assert.equal(nativeRafCalls.length, 1);
    for (const fn of msgListeners) {
        fn({ source: vmWin, data: { __pbHubCmd: 'throttle', hidden: true } });
    }
    const rafId = sandboxWindow.requestAnimationFrame(() => {});
    assert.equal(nativeRafCalls.length, 1);
    assert.ok(scheduledTimeouts.some((t) => t.delay >= 150));
    sandboxWindow.cancelAnimationFrame(rafId);

    for (const fn of msgListeners) {
        fn({ source: vmWin, data: { __pbHubCmd: 'throttle', hidden: false } });
    }
    sandboxWindow.requestAnimationFrame(() => {});
    assert.equal(nativeRafCalls.length, 2);

    // Bridge direta Webview -> Main no preload isolado
    assert.ok(preloadSrc.includes("ipcRenderer.send('hub:webview-direct-ws-frame'"));
    assert.ok(preloadSrc.includes("ipcRenderer.on('pb-direct-ws-send'"));
    assert.ok(preloadSrc.includes("ipcRenderer.on('pb-direct-throttle'"));
});

test('gui-server: getSnapshot com includeCatalogs=false e lite=true omite catalogos pesados e getSniperCatalogs devolve completo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-perf-snap-'));
    try {
        const controller = createHeadlessController({
            cwd: dir,
            configPath: join(dir, 'cfg.json'),
            sessionPath: join(dir, 'sess.json'),
            autoLoadSession: false,
            disableHeadlessHuntGuide: true,
            disableVotePolling: true,
        });
        try {
            const hooks = controller.attachExternalBridge({
                send: () => true,
                close: () => {},
                isReady: () => true,
            }, { waitForWelcome: true });

            hooks.onFrame(JSON.stringify({
                t: 'welcome',
                mercado: {
                    catalogo: [
                        { id: 1, nome: 'Poke Ball', categoria: 'bolas' },
                        { id: 205, nome: 'Revive', categoria: 'cura' },
                    ],
                },
                hunts: [{
                    slug: 'rota-1',
                    nome: 'Rota 1',
                    nivel: 10,
                    especies: [
                        { pokeId: 25, nome: 'Pikachu' },
                        { pokeId: 6, nome: 'Charizard' },
                    ],
                }],
                estado: {
                    cheio: true,
                    nick: 'PerfTester',
                    level: 100,
                    activeId: 10,
                    huntSlug: 'rota-1',
                    pokemons: [
                        { id: 10, speciesId: 25, nome: 'Pikachu', level: 80, hp: 100, maxHp: 100, slot: 1 },
                        { id: 11, speciesId: 6, nome: 'Charizard', level: 90, hp: 200, maxHp: 200 },
                    ],
                },
            }));

            const fullSnap = controller.getSnapshot({ includeHunts: false, advisorLists: false });
            assert.ok(fullSnap.sniper.catalogVersion);
            assert.ok(Array.isArray(fullSnap.sniper.marketItems) && fullSnap.sniper.marketItems.length >= 2);
            assert.ok(Array.isArray(fullSnap.sniper.marketSpecies) && fullSnap.sniper.marketSpecies.length >= 2);
            assert.ok(fullSnap.xpTrainer.availablePokemons.length >= 2);

            const liteSnap = controller.getSnapshot({ includeHunts: false, advisorLists: false, includeCatalogs: false, lite: true });
            for (const type of ['raid', 'showdown']) {
                const event = fullSnap.gameIntel.upcomingEvents[type];
                assert.deepEqual(liteSnap.gameIntel.upcomingEvents[type], event ? {
                    startsAt: event.startsAt, endsAt: event.endsAt, active: event.active, inscrito: event.inscrito,
                } : null);
            }
            assert.equal(liteSnap.sniper.catalogVersion, fullSnap.sniper.catalogVersion);
            assert.equal(liteSnap.sniper.marketItems, undefined);
            assert.equal(liteSnap.sniper.marketSpecies, undefined);
            assert.deepEqual(liteSnap.browserProfiles, []);
            assert.deepEqual(liteSnap.xpTrainer.availablePokemons, []);
            assert.deepEqual(liteSnap.gameIntel.outlandTier.tiers, []);
            assert.deepEqual(liteSnap.gameIntel.evolutionDexReady, []);
            assert.deepEqual(liteSnap.gameIntel.bestiary.species, []);
            assert.equal(liteSnap.gameIntel.teamBuilder, null);
            assert.equal(liteSnap.gameIntel.pvpMeta.modeFormations, undefined);
            assert.ok(Array.isArray(fullSnap.gameIntel.outlandTier.tiers) && fullSnap.gameIntel.outlandTier.tiers.length > 0);
            assert.ok(JSON.stringify(liteSnap).length < JSON.stringify(fullSnap).length);
            assert.equal(liteSnap.trainer.nick, 'PerfTester');

            const catalogs = controller.getSniperCatalogs();
            assert.equal(catalogs.catalogVersion, fullSnap.sniper.catalogVersion);
            assert.deepEqual(catalogs.marketItems, fullSnap.sniper.marketItems);
            assert.deepEqual(catalogs.marketSpecies, fullSnap.sniper.marketSpecies);
        } finally {
            controller.stop();
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
