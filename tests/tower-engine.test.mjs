// Testes unitarios e de integracao para Torre Eterna (tower-engine, protocol-engine e gui-server).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    ANDAR_100_TORRE,
    NIVEL_DO_ANDAR,
    TORRE_TOKEN_ID,
    chaveDoDiaTorre,
    custoDaTorre,
    dropsDoChefeTorre,
    evaluateAutoTowerEntry,
    evaluateTowerTeamSwap,
    getTowerRotationSummary,
    nivelDoAndar,
    normalizeTowerInfo,
    premioDaSemanaTorre,
    proximaViradaTorre,
    rotacaoDaChave,
    rotacaoDoDia,
    suggestSafeTowerTarget,
    torrePedeConfirmacao,
} from '../src/headless/tower-engine.mjs';
import { createFieldTracker, evaluateHeadlessTick } from '../src/headless/protocol-engine.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const TYPE_CHART = {
    ICE: { DRAGON: 2, FLYING: 2, FIRE: 0.5, STEEL: 0.5, WATER: 0.5, ICE: 0.5 },
    ELECTRIC: { WATER: 2, FLYING: 2, GROUND: 0, ELECTRIC: 0.5, GRASS: 0.5, DRAGON: 0.5 },
    FIRE: { GRASS: 2, ICE: 2, STEEL: 2, WATER: 0.5, FIRE: 0.5, ROCK: 0.5, DRAGON: 0.5 },
};

test('regras oficiais da Torre: niveis, custos, rotacao as 18h BRT e drops/premios', () => {
    assert.equal(NIVEL_DO_ANDAR[1], 20);
    assert.equal(NIVEL_DO_ANDAR[2], 40);
    assert.equal(nivelDoAndar(10), 400);
    assert.equal(nivelDoAndar(100), ANDAR_100_TORRE.nivel);
    assert.equal(nivelDoAndar(0), null);

    assert.equal(custoDaTorre(10), 1);
    assert.equal(custoDaTorre(60), 6);
    assert.equal(custoDaTorre(100), 10);
    assert.equal(custoDaTorre(70), null);

    // 2026-12-02 17:00 BRT = 20:00 UTC (rotacao 1 - Kanto e Johto); 18:05 BRT = 21:05 UTC (vira para rotacao 2 - Hoenn)
    const before18h = Date.parse('2026-12-02T20:00:00Z');
    const near18h = Date.parse('2026-12-02T20:45:00Z');
    const after18h = Date.parse('2026-12-02T21:05:00Z');
    assert.equal(chaveDoDiaTorre(before18h), '2026-12-02');
    assert.equal(rotacaoDoDia(before18h), 1);
    assert.equal(rotacaoDaChave('2026-12-02'), 1);
    assert.equal(torrePedeConfirmacao(before18h), false);
    assert.equal(torrePedeConfirmacao(near18h), true);
    assert.equal(proximaViradaTorre(before18h), Date.parse('2026-12-02T21:00:00Z'));

    assert.equal(chaveDoDiaTorre(after18h), '2026-12-03');
    assert.equal(rotacaoDoDia(after18h), 2);
    assert.equal(getTowerRotationSummary(2)?.nome, 'Hoenn');
    assert.equal(getTowerRotationSummary(1)?.bosses.at(-1)?.andar, 100);

    const drops10 = dropsDoChefeTorre(10);
    const drops100 = dropsDoChefeTorre(100);
    assert.equal(drops10.length, 6);
    assert.ok(drops100.find((d) => d.itemId === 70014).chance > drops10.find((d) => d.itemId === 70014).chance);
    assert.deepEqual(dropsDoChefeTorre(15), []);

    assert.deepEqual(premioDaSemanaTorre(1), { diamantes: 50, selo: true });
    assert.deepEqual(premioDaSemanaTorre(5), { diamantes: 20, selo: false });
    assert.deepEqual(premioDaSemanaTorre(50), { diamantes: 5, selo: false });
    assert.equal(premioDaSemanaTorre(101), null);
});

test('suggestSafeTowerTarget e normalizeTowerInfo escolhem alvo seguro pelos tokens e nivel da equipe', () => {
    const info = normalizeTowerInfo({
        rotacao: 1,
        ligada: true,
        usadaHoje: false,
        ativa: false,
        tokens: 8,
        recordeSemana: { andar: 42, posicao: 12, tempoMs: 125000 },
        marcos: [20, 99, 60],
    });
    assert.equal(info.rotacao, 1);
    assert.equal(info.rotacaoAmanha, 2);
    assert.deepEqual(info.marcos, [20, 60]);
    assert.equal(info.recordeSemana.andar, 42);

    const stateLv5000 = {
        level: 4000,
        items: { [TORRE_TOKEN_ID]: 8 },
        pokemons: [
            { id: 1, slot: 0, level: 4800 },
            { id: 2, slot: 1, level: 4600 },
            { id: 3, slot: 2, level: 4400 },
        ],
    };
    const suggested = suggestSafeTowerTarget(stateLv5000, 8);
    assert.equal(suggested, 40);
    assert.equal(suggestSafeTowerTarget({ ...stateLv5000, level: 5500, pokemons: [{ id: 1, slot: 0, level: 5500 }] }, 8), 50);
    assert.equal(suggestSafeTowerTarget(stateLv5000, 0), null);
});

test('evaluateTowerTeamSwap preserva HP baixo, substitui caido e troca por matchup em chefe', () => {
    const now = 100_000;
    const tracker = {};
    const stateDown = {
        torre: { andar: 15, alvo: 20 },
        activeId: 1,
        pokemons: [
            { id: 1, slot: 0, hp: 0, maxHp: 1000, level: 1500 },
            { id: 2, slot: 1, hp: 900, maxHp: 1000, level: 1400 },
        ],
    };
    assert.deepEqual(evaluateTowerTeamSwap(stateDown, { tracker, nowMs: now }), [{ t: 'team.active', pokemonId: 2 }]);
    // Cooldown de 3s bloqueia segunda troca imediata
    assert.deepEqual(evaluateTowerTeamSwap(stateDown, { tracker, nowMs: now + 1000 }), []);

    // HP <= 22% preserva pokemon ativo antes de morrer
    const trackerLow = {};
    const stateLow = {
        torre: { andar: 12, alvo: 20 },
        activeId: 1,
        pokemons: [
            { id: 1, slot: 0, hp: 200, maxHp: 1000, level: 1500 },
            { id: 2, slot: 1, hp: 800, maxHp: 1000, level: 1300 },
        ],
    };
    assert.deepEqual(evaluateTowerTeamSwap(stateLow, { tracker: trackerLow, nowMs: now }), [{ t: 'team.active', pokemonId: 2 }]);

    // Andar 10 da rotacao 1 (Articuno ICE): ativo DRAGON/FLYING (4x fraco) troca por aliado FIRE (0.5x resistente)
    const trackerBoss = {};
    const stateBoss = {
        torre: { andar: 10, alvo: 20 },
        activeId: 1,
        pokemons: [
            { id: 1, slot: 0, hp: 1000, maxHp: 1000, level: 2000, tipos: ['DRAGON', 'FLYING'] },
            { id: 2, slot: 1, hp: 900, maxHp: 1000, level: 1800, tipos: ['FIRE'] },
        ],
    };
    assert.deepEqual(
        evaluateTowerTeamSwap(stateBoss, {
            towerInfo: { rotacao: 1 },
            catalog: { typeChart: TYPE_CHART },
            tracker: trackerBoss,
            nowMs: now,
        }),
        [{ t: 'team.active', pokemonId: 2 }],
    );
});

test('evaluateAutoTowerEntry executa fluxo seguro em 2 passos (centro.ir -> torre.entrar)', () => {
    const safeNow = Date.parse('2026-12-02T15:00:00Z'); // 12:00 BRT, longe da virada 18h
    const baseState = {
        level: 2500,
        huntSlug: 'kanto-1',
        noCentro: false,
        items: { [TORRE_TOKEN_ID]: 5 },
        pokemons: [{ id: 1, slot: 0, level: 2500, hp: 1000, maxHp: 1000 }],
    };
    const towerInfo = { ligada: true, usadaHoje: false, ativa: false, tokens: 5 };

    // Desligado por padrao
    assert.deepEqual(evaluateAutoTowerEntry(baseState, { towerInfo, config: {}, tracker: {}, nowMs: safeNow }), []);

    // Reserva de tokens bloqueia se sobrar menos que o custo
    assert.deepEqual(
        evaluateAutoTowerEntry(baseState, {
            towerInfo,
            config: { autoTowerEnabled: true, autoTowerTarget: 30, autoTowerReserveTokens: 4 },
            tracker: {},
            nowMs: safeNow,
        }),
        [],
    );

    // Em combate ou com caido prioritario nao sai da hunt
    assert.deepEqual(
        evaluateAutoTowerEntry(baseState, {
            towerInfo,
            config: { autoTowerEnabled: true, autoTowerTarget: 20 },
            tracker: {},
            nowMs: safeNow,
            combatLockMs: 1500,
        }),
        [],
    );

    // Passo 1: fora de combate na hunt -> vai para o Centro e marca pendente
    const tracker = {};
    const step1 = evaluateAutoTowerEntry(baseState, {
        towerInfo,
        config: { autoTowerEnabled: true, autoTowerTarget: 20 },
        tracker,
        nowMs: safeNow,
    });
    assert.deepEqual(step1, [{ t: 'centro.ir' }]);
    assert.equal(tracker.towerPendingEntry?.target, 20);

    // Passo 2: ja no Centro -> envia torre.entrar e limpa pendente
    const centerState = { ...baseState, noCentro: true, centroLivreEm: 0 };
    const step2 = evaluateAutoTowerEntry(centerState, {
        towerInfo,
        config: { autoTowerEnabled: true, autoTowerTarget: 20 },
        tracker,
        nowMs: safeNow + 2000,
    });
    assert.deepEqual(step2, [{ t: 'torre.entrar', alvo: 20 }]);
    assert.equal(tracker.towerPendingEntry, null);
});

test('evaluateHeadlessTick trava curas, troca de hunt e eventos dentro da Torre, mas mantem captura e troca de equipe', () => {
    const field = createFieldTracker();
    const now = Date.parse('2026-12-02T15:00:00Z');
    field.applyCampoInit({ ts: now, mobs: [{ s: 2, n: 'Snorunt', p: 361, nv: 40, x: true, xr: 15_000 }] }, now);

    const tracker = { lastRestockAt: now, lastPassAttemptAt: now, lastPreyActionAt: now };
    const stateInTower = {
        level: 2000,
        gold: 1_000_000,
        noCentro: true, // mesmo com noCentro/automation quebrados, state.torre bloqueia centro.curar e auto.set
        torre: { andar: 12, alvo: 20, restam: 30, tempoMs: 5000 },
        activeId: 1,
        balls: { 1: 100, 2: 50, 3: 50 },
        items: { 200: 100, 205: 50, 70090: 1, 70095: 24 },
        automation: { autoPotion: false, autoRevive: false, autoVoltarHunt: false },
        pokemons: [
            { id: 1, slot: 0, hp: 150, maxHp: 1000, level: 2000 },
            { id: 2, slot: 1, hp: 950, maxHp: 1000, level: 1900 },
        ],
    };

    const actions = evaluateHeadlessTick({
        state: stateInTower,
        field,
        catalog: { typeChart: TYPE_CHART },
        config: {
            caidosEnabled: true,
            ensureNativeAutoHeal: true,
            autoMisticoEnter: true,
            autoSafariSmart: true,
            autoTowerTeamSwap: true,
            targetHuntSlug: 'kanto-1',
        },
        tracker,
        nowMs: now + 1500,
        towerInfo: { rotacao: 1, ligada: true },
    });

    const types = actions.map((a) => a.t);
    assert.equal(types.includes('auto.set'), false);
    assert.equal(types.includes('centro.curar'), false);
    assert.equal(types.includes('hunt.select'), false);
    assert.equal(types.includes('item.use'), false);
    assert.equal(types.includes('mistico.entrar'), false);
    assert.equal(types.includes('safari.entrar'), false);
    assert.ok(types.includes('ball.throw'));
    assert.ok(types.includes('team.active'));

    // Com towerPendingEntry no Centro, nao dispara hunt.select antes de entrar na Torre
    const pendingTracker = { towerPendingEntry: { target: 10, manual: true, requestedAt: now } };
    const pendingActions = evaluateHeadlessTick({
        state: {
            level: 2000,
            noCentro: true,
            centroLivreEm: 0,
            items: { 70090: 1 },
            automation: { autoPotion: true, autoRevive: true, autoVoltarHunt: true },
            pokemons: [{ id: 1, slot: 0, hp: 1000, maxHp: 1000, level: 2000 }],
        },
        field: createFieldTracker(),
        config: { targetHuntSlug: 'kanto-1', autoMisticoEnter: true, restockEnabled: false },
        tracker: pendingTracker,
        nowMs: now + 6000,
    });
    assert.equal(pendingActions.some((a) => a.t === 'hunt.select'), false);
    assert.equal(pendingActions.some((a) => a.t === 'mistico.entrar'), false);
});

test('gui-server ingere mensagens da Torre, normaliza config e expoe snapshot completo', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nexo-tower-gui-'));
    let activeWs = null;
    const sentFrames = [];

    const ctrl = createHeadlessController({
        cwd: tempDir,
        configPath: join(tempDir, 'cfg.json'),
        disableHeadlessHuntGuide: true,
        pingIntervalMs: 60_000,
        watchdogIntervalMs: 60_000,
        resolveSession: () => ({ nick: 'AshTower', token: 'tok-tower', provedor: 'pokeidle' }),
        wsFactory: () => {
            activeWs = {
                readyState: 1,
                send(raw) {
                    sentFrames.push(JSON.parse(String(raw)));
                },
                close() {
                    this.readyState = 3;
                },
            };
            return activeWs;
        },
    });

    try {
        await ctrl.start();
        const emitMsg = (obj) => activeWs.onmessage?.({ data: JSON.stringify(obj) });
        activeWs.onopen?.();
        emitMsg({
            t: 'welcome',
            torre: { ligada: true },
            tabelaTipos: TYPE_CHART,
            estado: {
                nick: 'AshTower',
                level: 2500,
                gold: 100_000,
                noCentro: false,
                huntSlug: 'kanto-1',
                items: { [TORRE_TOKEN_ID]: 6 },
                pokemons: [{ id: 1, slot: 0, speciesId: 6, nome: 'Charizard', level: 2500, hp: 1000, maxHp: 1000 }],
            },
        });

        const cfgRes = ctrl.updateConfig({
            autoTowerEnabled: true,
            autoTowerTarget: 30,
            autoTowerTeamSwap: false,
            autoTowerReserveTokens: 2,
            autoTowerAvoidNearReset: false,
        });
        const snapCfg = ctrl.getSnapshot({ includeHunts: false }).config;
        assert.equal(Boolean(cfgRes?.autoTowerEnabled ?? cfgRes?.config?.autoTowerEnabled ?? snapCfg.autoTowerEnabled), true);
        assert.equal(snapCfg.autoTowerEnabled, true);
        assert.equal(snapCfg.autoTowerTarget, 30);
        assert.equal(snapCfg.autoTowerTeamSwap, false);
        assert.equal(snapCfg.autoTowerReserveTokens, 2);
        assert.equal(snapCfg.autoTowerAvoidNearReset, false);

        // Testa agendamento manual tower-enter fora do Centro -> envia centro.ir
        const enterQueued = await ctrl.triggerAction('tower-enter', { alvo: 30 });
        assert.equal(enterQueued, true);
        assert.ok(sentFrames.some((f) => f.t === 'centro.ir'));

        emitMsg({
            t: 'torre',
            info: { rotacao: 1, ligada: true, usadaHoje: false, ativa: false, tokens: 6, marcos: [20] },
        });
        emitMsg({
            t: 'ranking',
            aba: 'torre',
            semana: '2026-W49',
            eu: { andar: 25, posicao: 7 },
            linhas: [{ rank: 1, nick: 'Red', valor: 100 }],
        });
        emitMsg({
            t: 'estado',
            estado: {
                noCentro: false,
                torre: { andar: 20, alvo: 30, restam: 5, tempoMs: 42000 },
            },
        });
        emitMsg({
            t: 'batalha',
            ev: [
                { k: 'torreEntrou', andar: 1, alvo: 30 },
                { k: 'torreChefe', pokeId: 145, drops: [{ itemId: 70014, nome: 'Mega Stone Fragment', qtd: 1 }] },
            ],
        });

        const snap = ctrl.getSnapshot({ includeHunts: false });
        assert.equal(snap.trainer.inTower, true);
        assert.equal(snap.trainer.canSwapHunt, false);
        assert.ok(snap.trainer.huntName.includes('Torre'));
        assert.equal(snap.gameIntel.tower.inTower, true);
        assert.equal(snap.gameIntel.tower.floor, 20);
        assert.equal(snap.gameIntel.tower.target, 30);
        assert.equal(snap.gameIntel.tower.ranking?.linhas?.[0]?.nick, 'Red');
        assert.equal(snap.gameIntel.tower.session?.bossesDefeated, 1);
        assert.equal(snap.gameIntel.tower.session?.drops?.[0]?.itemId, 70014);
        assert.equal(snap.gameIntel.tower.milestones?.[0]?.nome, 'Aventureiro');

        // setHunt bloqueia troca enquanto estiver dentro da Torre
        assert.equal(ctrl.setHunt('kanto-2'), false);
        assert.ok(sentFrames.some((f) => f.t === 'torre.info'));

        // Ao sair com tower-leave envia torre.sair
        const left = await ctrl.triggerAction('tower-leave', {});
        assert.equal(left, true);
        assert.ok(sentFrames.some((f) => f.t === 'torre.sair'));
    } finally {
        await ctrl.stop();
        rmSync(tempDir, { recursive: true, force: true });
    }
});

test('arquivos novos e alterados da Torre nao contem travessao (em-dash U+2014)', () => {
    const files = [
        'src/headless/tower-engine.mjs',
        'src/headless/protocol-engine.mjs',
        'src/headless/gui-server.mjs',
        'src/electron/renderer.html',
        'src/electron/renderer.js',
        'src/electron/styles.css',
        'tests/tower-engine.test.mjs',
    ];
    for (const rel of files) {
        const content = readFileSync(rel, 'utf8');
        assert.equal(content.includes('\u2014'), false, `Em-dash encontrado em ${rel}`);
    }
});
