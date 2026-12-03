import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate, setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM, VirtualConsole } from 'jsdom';

const base = new URL('../src/electron/', import.meta.url);
const html = readFileSync(new URL('renderer.html', base), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)]
    .map(([, name]) => readFileSync(new URL(name, base), 'utf8'));
const source = scripts.join('\n').replace(/^init\(\);$/m, 'window.rendererReady = init();');

function savedAccounts() {
    return Object.fromEntries([1, 2, 3, 4].map((account) => [
        account,
        {
            status: 'paused',
            trainer: { nick: `Treinador ${account}` },
            session: { nick: `Treinador ${account}` },
            config: { dailyPassEnabled: false, minGoldReserve: account * 1000 },
        },
    ]));
}

async function mountHub(t, initialSnapshots = savedAccounts()) {
    const errors = [];
    const console = new VirtualConsole();
    console.on('jsdomError', (error) => errors.push(error));
    const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
        runScripts: 'outside-only',
        url: 'https://nexo.test/renderer.html',
        pretendToBeVisual: true,
        virtualConsole: console,
    });
    const { window } = dom;
    t.after(() => {
        window.close();
        assert.deepEqual(errors.map(({ message }) => message), []);
    });

    const calls = [];
    const snapshots = structuredClone(initialSnapshots);
    const actionReplies = new Map();
    const soundWrites = [];
    let sound = { enabled: true, events: {} };
    window.pokeHub = new Proxy({
        getWebviewPreload: async () => '',
        getAllSnapshots: async () => structuredClone(snapshots),
        attachWebview: async (account) => {
            calls.push({ action: 'attach-webview', account });
            const reply = actionReplies.get(`attach-webview:${account}`);
            if (reply) return reply();
            snapshots[account].status = 'bridge';
            return { ok: true };
        },
        detachWebview: async (account, payload) => {
            calls.push({ action: 'detach-webview', account, payload: structuredClone(payload) });
            const reply = actionReplies.get(`detach-webview:${account}`);
            if (reply) return reply();
            snapshots[account].status = payload.startHeadless ? 'connected' : 'disconnected';
            return { ok: true, snapshots: structuredClone(snapshots) };
        },
        getSoundConfig: async () => structuredClone(sound),
        setSoundConfig: async (patch) => {
            const changes = structuredClone(patch);
            soundWrites.push(changes);
            if (changes.event && changes.channel) (sound.events[changes.event] ??= {})[changes.channel] = changes.value;
            if ('enabled' in changes) sound = { ...sound, enabled: changes.enabled };
            return structuredClone(sound);
        },
        action: async (account, action, payload) => {
            calls.push({ action, account, payload: structuredClone(payload) });
            const reply = actionReplies.get(`${action}:${account}`);
            if (reply) return reply();
            if (action === 'set-config') Object.assign(snapshots[account].config, payload.config);
            if (action === 'pause') snapshots[account].status = 'paused';
            if (action === 'start') snapshots[account].status = 'connected';
            return { ok: true, snapshots: structuredClone(snapshots) };
        },
    }, { get: (target, key) => target[key] ?? (async () => null) });

    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function (returnValue = '') {
        this.returnValue = returnValue;
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };
    window.document.addEventListener('submit', (event) => {
        if (event.target.getAttribute('method') !== 'dialog') return;
        event.preventDefault();
        event.target.closest('dialog')?.close(event.submitter?.value);
    });
    window.eval(source);
    assert.ok(window.rendererReady, 'inicialização do renderer encontrada');
    await window.rendererReady;
    await setImmediate();

    const element = (selector) => {
        const node = window.document.querySelector(selector);
        assert.ok(node, `controle encontrado: ${selector}`);
        return node;
    };
    const click = async (selector) => {
        element(selector).click();
        await setImmediate();
    };
    const change = async (selector, value, type = 'change') => {
        const node = element(selector);
        if (typeof value === 'boolean') node.checked = value;
        else node.value = value;
        node.dispatchEvent(new window.Event(type, { bubbles: true }));
        await setImmediate();
    };
    const waitFor = async (predicate, message) => {
        const end = Date.now() + 2500;
        while (!predicate() && Date.now() < end) await setTimeout(20);
        assert.ok(predicate(), message);
    };
    return { window, element, click, change, waitFor, calls, snapshots, actionReplies, soundWrites };
}

test('cenários acompanham o Pokémon de cada conta e a preferência de animação é salva', async (t) => {
    const accounts = savedAccounts();
    for (const [index, dex] of [4, 3, 9, 25].entries()) {
        accounts[index + 1].activePokemon = { speciesId: dex, spriteDex: dex };
    }
    const { window, element, change } = await mountHub(t, accounts);
    for (const [index, habitat] of ['embers', 'meadow', 'tide', 'night'].entries()) {
        assert.equal(element(`#wv-slot-${index + 1}`).dataset.habitat, habitat);
    }
    assert.equal(element('#habitatStyle').value, 'still');
    for (const mode of ['animated', 'off']) {
        await change('#habitatStyle', mode);
        assert.equal(window.document.documentElement.dataset.habitatStyle, mode);
        assert.equal(window.localStorage.getItem('nexo.habitatStyle'), mode);
    }
});

test('os quatro modos preservam o jogo e só a confirmação do Eco inicia Headless', async (t) => {
    const { window, element, click, change, calls } = await mountHub(t);
    await click('.acc-tab[data-acc="2"]');
    await click('#btnToggleEmbedded');
    assert.deepEqual(calls, [{ action: 'attach-webview', account: 2 }]);
    const game = element('#wv-body-2 webview[partition="persist:conta2"]');

    for (const mode of ['grid', 'panel-only', 'panels-grid', 'split']) {
        await click(`[data-view="${mode}"]`);
        assert.ok(element('#workspace').classList.contains(`mode-${mode}`));
        assert.ok(game.isConnected, `jogo continua aberto no modo ${mode}`);
    }
    await change('#viewModeSelect', 'grid');
    assert.ok(element('#workspace').classList.contains('mode-grid'));
    await click('#btnAllHeadless');
    assert.ok(element('#ecoConfirm').open);
    assert.equal(calls.length, 1);
    await click('#btnCancelEco');
    assert.ok(!element('#ecoConfirm').open);
    assert.ok(game.isConnected);

    await click('#btnAllHeadless');
    await click('#btnConfirmEco');
    assert.deepEqual(calls.at(-1), {
        action: 'detach-webview', account: 2, payload: { startHeadless: true },
    });
    assert.equal(calls.length, 2);
    assert.equal(game.isConnected, false);
    assert.equal(window.document.querySelector('#wv-body-2 webview'), null);
});

test('Sniper preenche, cancela e salva a edição de uma regra da conta ativa', async (t) => {
    const fixture = savedAccounts();
    const rule = {
        id: 'regra-pikachu', kind: 'pokemon', speciesId: 25, speciesName: 'Pikachu',
        minLevel: 10, maxLevel: 50, minNota: 4, minPower: 2, minIv: 80,
        onlyShiny: true, currency: 'orb', maxPrice: 15, maxQty: 2, autoBuy: false,
        boughtQty: 1, enabled: false,
    };
    fixture[1].config.sniperRules = [rule];
    fixture[1].sniper = { rules: [rule] };
    const { element, click, change, calls, actionReplies } = await mountHub(t, fixture);
    await click('[data-subtab="automation"]');
    await click('[data-sn-act="edit"]');
    assert.equal(element('#sniperPokeInput').value, 'Pikachu (#25)');
    assert.equal(element('#sniperMinPower').value, '2');
    assert.equal(element('#sniperOnlyShiny').checked, true);
    await click('#btnSniperCancelEdit');
    assert.equal(element('#btnSniperAdd').textContent, 'Adicionar');
    assert.equal(calls.length, 0);

    await click('[data-sn-act="edit"]');
    await change('#sniperMaxPrice', '20');
    actionReplies.set('set-config:1', () => ({ ok: false, error: 'Falha simulada' }));
    await click('#btnSniperAdd');
    assert.equal(element('#btnSniperAdd').textContent, 'Salvar regra');
    assert.equal(element('#sniperMaxPrice').value, '20');
    actionReplies.set('set-config:1', () => ({ ok: true }));
    await click('#btnSniperAdd');
    assert.deepEqual(calls.at(-1), {
        action: 'set-config', account: 1, payload: {
            config: { sniperRuleEdit: {
                id: rule.id, kind: rule.kind, speciesId: rule.speciesId, speciesName: rule.speciesName,
                minLevel: 10, maxLevel: 50, minNota: 4, minPower: 2, minIv: 80,
                onlyShiny: true, currency: 'orb', maxPrice: 20, maxQty: 2, autoBuy: false,
            } },
        },
    });
    assert.equal(element('#btnSniperAdd').textContent, 'Adicionar');
    await click('[data-sn-act="edit"]');
    await click('.acc-tab[data-acc="2"]');
    assert.equal(element('#btnSniperAdd').textContent, 'Adicionar');
});

test('falha parcial no Eco mantém o jogo afetado e conclui a transição da outra conta', async (t) => {
    const { window, element, click, waitFor, calls, actionReplies } = await mountHub(t);
    await click('[data-view="grid"]');
    await click('[data-slot-act="game"][data-slot="1"]');
    await click('[data-slot-act="game"][data-slot="2"]');
    const failedGame = element('#wv-body-1 webview');
    actionReplies.set('detach-webview:1', () => ({ ok: false, error: 'Falha simulada' }));

    await click('#btnAllHeadless');
    assert.equal(element('#ecoConfirmAccounts').querySelectorAll('li').length, 2);
    await click('#btnConfirmEco');
    await waitFor(() => calls.filter(({ action }) => action === 'detach-webview').length === 2, 'ambos os jogos processados');
    assert.equal(failedGame.isConnected, true);
    assert.equal(window.document.querySelector('#wv-body-2 webview'), null);
});

test('Configurações abre nos quatro modos e a edição contextual preserva a conta ativa', async (t) => {
    const { element, click, change, calls, snapshots } = await mountHub(t);
    for (const mode of ['split', 'grid', 'panel-only', 'panels-grid']) {
        await click(`[data-view="${mode}"]`);
        await click('#btnSettings');
        assert.ok(element('#automationSettings').open, `Configurações em ${mode}`);
        assert.equal(element('#automationSettingsAccount').value, '1');
        assert.ok(element('#workspace').classList.contains(`mode-${mode}`));
        element('#automationSettings').close();
    }

    await click('.pcard [data-open-settings][data-settings-account="3"]');
    assert.equal(element('#automationSettingsAccount').value, '3');
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
    assert.ok(element('#workspace').classList.contains('mode-panels-grid'));
    await change('#automationSettingsAccount', '4');
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
    assert.equal(element('#cReserve').value, '4000');
    await change('#cReserve', '17000', 'input');
    element('#automationSettings').close();
    await setImmediate();

    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [4]);
    assert.equal(snapshots[4].config.minGoldReserve, 17000);
    assert.equal(snapshots[1].config.minGoldReserve, 1000);

    await click('[data-view="grid"]');
    await click('[data-open-settings][data-settings-account="2"]');
    assert.equal(element('#automationSettingsAccount').value, '2');
    assert.ok(element('#workspace').classList.contains('mode-grid'));
    await click('#colModeRow [data-col-mode="topcatch"]');
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    assert.equal(snapshots[2].config.farmObjective, 'topcatch');
    assert.notEqual(snapshots[1].config.farmObjective, 'topcatch');
});

test('busca de Configurações navega até o controle de limite', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('#btnSettings');
    await change('#settingsSearch', 'reserva de gold', 'input');
    const results = Array.from(window.document.querySelectorAll('[data-settings-result]'));
    const result = results.find((button) => /reserva/i.test(button.textContent));
    assert.ok(result, 'busca por reserva de gold encontra o campo');
    result.click();
    await setImmediate();
    const reserve = element('#cReserve');
    assert.equal(reserve.closest('[hidden], .hidden'), null);
    assert.equal(window.document.activeElement, reserve);
    assert.equal(element('#automationSettingsBody').dataset.configGroup, 'purchases');
});

test('fechar Configurações em Perfis mantém os cartões da aba Automação acessíveis', async (t) => {
    const { element, click } = await mountHub(t);
    await click('#btnSettings');
    await click('[data-settings-group="profiles"]');
    assert.equal(element('[data-card="routines"]').hidden, true);
    assert.equal(element('[data-card="prefs"]').hidden, true);
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    await click('[data-subtab="automation"]');
    assert.ok(!element('#tab-automation').classList.contains('hidden'));
    assert.equal(element('#tab-automation [data-card="routines"]').hidden, false);
    assert.equal(element('#tab-automation [data-card="prefs"]').hidden, false);
});

test('salvamento rejeitado preserva o valor, permite tentar novamente e desfazer na mesma conta', async (t) => {
    const { window, element, click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    actionReplies.set('set-config:2', () => ({ ok: false, error: 'Conexão indisponível' }));
    await change('#cPass', true);
    await waitFor(() => window.document.querySelector('#btnCfgRetry'), 'falha inclui botão de nova tentativa');
    assert.equal(element('#cPass').checked, true);
    assert.equal(snapshots[2].config.dailyPassEnabled, false);

    actionReplies.delete('set-config:2');
    await click('#btnCfgRetry');
    await waitFor(() => window.document.querySelector('#btnCfgUndo'), 'sucesso inclui botão desfazer');
    assert.equal(snapshots[2].config.dailyPassEnabled, true);
    assert.equal(snapshots[1].config.dailyPassEnabled, false);
    await click('#btnCfgUndo');
    assert.equal(snapshots[2].config.dailyPassEnabled, false);
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [2, 2, 2]);

    await change('#cPass', true);
    await waitFor(() => snapshots[2].config.dailyPassEnabled, 'é possível refazer a mesma edição logo após desfazer');
});

test('resposta atrasada de uma conta preserva as alterações em outra conta', async (t) => {
    const { element, click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    const { promise, resolve } = Promise.withResolvers();
    actionReplies.set('set-config:2', () => promise);
    await change('#cReserve', '55000', 'input');
    await waitFor(() => calls.some(({ action, account }) => action === 'set-config' && account === 2), 'salvamento da conta 2 enviado');

    await change('#automationSettingsAccount', '3');
    assert.equal(element('#cReserve').value, '3000');
    await change('#cReserve', '66000', 'input');
    snapshots[2].config.minGoldReserve = 55000;
    resolve({ ok: true, snapshots: structuredClone(snapshots) });

    await waitFor(() => snapshots[3].config.minGoldReserve === 66000, 'alteração da conta 3 salva');
    assert.equal(element('#automationSettingsAccount').value, '3');
    assert.equal(element('#cReserve').value, '66000');
    assert.equal(snapshots[2].config.minGoldReserve, 55000);
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [2, 3]);
});

test('trocar conta enquanto o salvamento está pendente envia a edição seguinte uma vez', async (t) => {
    const { click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    const { promise, resolve } = Promise.withResolvers();
    actionReplies.set('set-config:2', () => promise);
    await change('#cReserve', '55000', 'input');
    await waitFor(() => calls.some(({ action }) => action === 'set-config'), 'primeira edição enviada');

    await change('#cReserve', '56000', 'input');
    await change('#automationSettingsAccount', '3');
    actionReplies.delete('set-config:2');
    snapshots[2].config.minGoldReserve = 55000;
    resolve({ ok: true, snapshots: structuredClone(snapshots) });
    await waitFor(() => snapshots[2].config.minGoldReserve === 56000, 'segunda edição salva');
    await setImmediate();

    const saves = calls.filter(({ action }) => action === 'set-config');
    assert.deepEqual(saves.map(({ account, payload }) => [account, payload.config.minGoldReserve]), [[2, 55000], [2, 56000]]);
});

test('cópia aplica somente nos destinos marcados e mostra falhas sem contabilizá-las como sucesso', async (t) => {
    const { element, click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('#btnCopyCfg');
    assert.ok(element('#copyConfigDialog').open);
    assert.equal(calls.filter(({ action }) => action === 'set-config').length, 0);

    await change('[data-copy-account="1"]', true);
    await change('[data-copy-account="3"]', true);
    await change('[data-copy-account="4"]', false);
    actionReplies.set('set-config:3', () => null);
    await click('#btnConfirmCfgCopy');
    await waitFor(() => /falh|não|erro/i.test(element('#copyConfigStatus').textContent), 'destino com falha sinalizado');
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [1, 3]);
    assert.equal(snapshots[1].config.minGoldReserve, 2000);
    assert.equal(snapshots[3].config.minGoldReserve, 3000);
    assert.equal(snapshots[4].config.minGoldReserve, 4000);
});

test('cópia permite incluir configurações e regras do Sniper do Mercado zerando boughtQty no destino', async (t) => {
    const fixture = savedAccounts();
    fixture[2].config = {
        ...fixture[2].config,
        sniperEnabled: true,
        sniperHideLotteryPopup: false,
        sniperIntervalSec: 15,
        sniperMinGoldReserve: 50000,
        sniperMinOrbsReserve: 10,
        sniperRules: [{
            id: 'sr_1',
            kind: 'item',
            itemId: 205,
            itemName: 'Revive',
            currency: 'gold',
            maxPrice: 1200,
            maxQty: 5,
            boughtQty: 3,
            autoBuy: true,
            enabled: true,
        }],
    };
    const { element, click, change, waitFor, snapshots } = await mountHub(t, fixture);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('#btnCopyCfg');
    assert.ok(element('#copyConfigDialog').open);
    assert.equal(element('#copyIncludeGeneral').checked, true);
    assert.equal(element('#copyIncludeSniper').checked, false);

    await change('#copyIncludeSniper', true);
    await change('[data-copy-account="1"]', true);
    await click('#btnConfirmCfgCopy');
    await waitFor(() => /Copiado/i.test(element('#copyConfigStatus').textContent), 'cópia com Sniper concluída');

    assert.equal(snapshots[1].config.minGoldReserve, 2000);
    assert.equal(snapshots[1].config.sniperEnabled, true);
    assert.equal(snapshots[1].config.sniperHideLotteryPopup, false);
    assert.equal(snapshots[1].config.sniperIntervalSec, 15);
    assert.equal(snapshots[1].config.sniperMinGoldReserve, 50000);
    assert.equal(snapshots[1].config.sniperMinOrbsReserve, 10);
    assert.equal(snapshots[1].config.sniperRules.length, 1);
    assert.equal(snapshots[1].config.sniperRules[0].itemId, 205);
    assert.equal(snapshots[1].config.sniperRules[0].boughtQty, 0);
    assert.equal(snapshots[2].config.sniperRules[0].boughtQty, 3);
});

test('botão de cópia no card do Sniper copia apenas o Sniper sem sobrescrever automação geral', async (t) => {
    const fixture = savedAccounts();
    fixture[1].config = {
        ...fixture[1].config,
        sniperEnabled: true,
        sniperHideLotteryPopup: true,
        sniperIntervalSec: 20,
        sniperMinGoldReserve: 75000,
        sniperMinOrbsReserve: 5,
        sniperRules: [{
            id: 'sr_pk_1',
            kind: 'pokemon',
            speciesId: 25,
            speciesName: 'Pikachu',
            minLevel: 10,
            maxLevel: 50,
            minNota: 4,
            minPower: 2,
            minIv: 80,
            onlyShiny: true,
            currency: 'orb',
            maxPrice: 15,
            maxQty: 2,
            boughtQty: 1,
            autoBuy: false,
            enabled: true,
        }],
    };
    const { element, click, change, waitFor, snapshots } = await mountHub(t, fixture);
    await click('#btnCopySniperCfg');
    assert.ok(element('#copyConfigDialog').open);
    assert.equal(element('#copyIncludeSniper').checked, true);
    assert.equal(element('#copyIncludeGeneral').checked, false);

    await change('[data-copy-account="3"]', true);
    assert.equal(element('#btnConfirmCfgCopy').disabled, false);
    await change('#copyIncludeSniper', false);
    assert.equal(element('#btnConfirmCfgCopy').disabled, true);
    await change('#copyIncludeSniper', true);
    assert.equal(element('#btnConfirmCfgCopy').disabled, false);

    await click('#btnConfirmCfgCopy');
    await waitFor(() => /Copiado/i.test(element('#copyConfigStatus').textContent), 'cópia direta do Sniper concluída');

    assert.equal(snapshots[3].config.minGoldReserve, 3000);
    assert.equal(snapshots[3].config.sniperEnabled, true);
    assert.equal(snapshots[3].config.sniperIntervalSec, 20);
    assert.equal(snapshots[3].config.sniperMinGoldReserve, 75000);
    assert.equal(snapshots[3].config.sniperMinOrbsReserve, 5);
    assert.equal(snapshots[3].config.sniperRules[0].speciesId, 25);
    assert.equal(snapshots[3].config.sniperRules[0].onlyShiny, true);
    assert.equal(snapshots[3].config.sniperRules[0].boughtQty, 0);
});

test('ações da Grade conectam, reconectam, retomam e abrem o jogo da conta indicada', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'disconnected';
    delete fixture[1].session;
    fixture[2].status = 'error';
    fixture[2].session.exp = Math.floor(Date.now() / 1000) - 60;
    fixture[4].status = 'connected';
    const { element, click, calls } = await mountHub(t, fixture);
    await click('[data-view="grid"]');

    const actions = ['Conectar conta', 'Reconectar', 'Retomar farm', 'Abrir jogo'];
    for (const [index, label] of actions.entries()) {
        const selector = `[data-slot-act="primary"][data-slot="${index + 1}"]`;
        assert.equal(element(selector).textContent, label);
        assert.ok(element(selector).closest('.wv-bar'));
        assert.equal(element(`[data-slot-act="game"][data-slot="${index + 1}"]`).hidden, label === 'Abrir jogo');
        await click(selector);
    }
    assert.deepEqual(calls, [
        { action: 'login-pokeidle', account: 1, payload: { interactive: true } },
        { action: 'login-pokeidle', account: 2, payload: { interactive: true } },
        { action: 'start', account: 3, payload: {} },
        { action: 'attach-webview', account: 4 },
    ]);
});

test('Destaque 1+3 segue a conta ativa e permite destacar outra sem mudar a ordenação', async (t) => {
    const fixture = savedAccounts();
    fixture[3].trainer.level = 100;
    const { element, click, change } = await mountHub(t, fixture);
    await click('[data-view="grid"]');
    await change('#accSortSelect', 'level');
    await click('.acc-tab[data-acc="2"]');
    await click('[data-grid-layout="focus"]');
    assert.ok(element('#wv-slot-2').classList.contains('grid-featured'));
    assert.equal(element('#wv-slot-2').style.gridColumn, '1');
    assert.ok(element('[data-slot-act="feature"][data-slot="2"]').disabled);

    const trigger = element('#wv-slot-4 .wv-options-trigger');
    const menu = element('#' + trigger.getAttribute('popovertarget'));
    assert.equal(menu.getAttribute('popover'), 'auto');
    await click('#wv-slot-4 [data-slot-act="feature"]');
    assert.ok(element('.acc-tab[data-acc="4"]').classList.contains('active'));
    assert.ok(element('#wv-slot-4').classList.contains('grid-featured'));
    assert.equal(element('#wv-slot-4').style.gridColumn, '1');
    assert.equal(element('#accSortSelect').value, 'level');

    await click('[data-grid-layout="cols"]');
    assert.equal(element('#wv-slot-3').style.gridColumn, '1');
    assert.equal(element('#wv-slot-4').classList.contains('grid-featured'), false);
});

test('falha ao abrir jogo informa a conta afetada e permite nova tentativa', async (t) => {
    const { window, element, click, waitFor, calls, actionReplies } = await mountHub(t);
    await click('[data-view="grid"]');
    const selector = '[data-slot-act="game"][data-slot="2"]';
    actionReplies.set('attach-webview:2', () => ({ ok: false, error: 'Janela indisponível' }));
    await click(selector);
    await waitFor(() => element('#toastStack').textContent.includes('Janela indisponível'), 'erro de abertura exibido');
    assert.match(element('#toastStack').textContent, /Conta 2/);
    assert.equal(window.document.querySelector('#wv-body-2 webview'), null);

    actionReplies.delete('attach-webview:2');
    await click(selector);
    assert.ok(element('#wv-body-2 webview[partition="persist:conta2"]'));
    assert.deepEqual(calls.map(({ action, account }) => [action, account]), [['attach-webview', 2], ['attach-webview', 2]]);
});

test('preferências globais de notificações e conexões por conta acionam os serviços corretos', async (t) => {
    const { element, click, change, calls, soundWrites } = await mountHub(t);
    await click('#btnSettings');
    await click('[data-settings-tab="notifications"]');
    assert.equal(element('#settingsAppScope').hidden, false);
    await change('[data-alert-ch="toast"][data-alert-ev="shinyMiss"]', true);
    assert.ok(soundWrites.some(({ event, channel, value }) => event === 'shinyMiss' && channel === 'toast' && value === true));
    assert.equal(calls.length, 0);

    await click('[data-settings-tab="connections"]');
    await change('#automationSettingsAccount', '3');
    assert.equal(element('#settingsAppScope').hidden, true);
    await click('#btnLoginPokeIdle');
    assert.deepEqual(calls.at(-1), { action: 'login-pokeidle', account: 3, payload: { interactive: true } });
    await click('#btnSettingsMobile');
    assert.equal(element('#automationSettings').open, false);
    assert.equal(element('#mobileSyncModal').classList.contains('hidden'), false);
});

test('Aparência altera o tema do Hub e cor de destaque se aplica apenas à conta em edição', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('#btnSettings');
    await click('[data-settings-tab="appearance"]');
    await click('[data-theme-pick="grafite"]');
    assert.equal(window.nexoIcons.getTheme(), 'grafite');
    assert.equal(element('[data-theme-pick="grafite"]').getAttribute('aria-checked'), 'true');

    await click('[data-settings-tab="accent"]');
    await change('#automationSettingsAccount', '2');
    const activeAccent = window.nexoIcons.accountAccent(1);
    await click('[data-accent-pick="rosa"]');
    assert.equal(window.nexoIcons.accountAccent(2), 'rosa');
    assert.equal(window.nexoIcons.accountAccent(1), activeAccent);
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
});

test('Exibir dados controla os KPIs nas telas das contas e guarda a preferência', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('[data-view="grid"]');
    await click('#monitorDisplay summary');
    const kpis = '[data-monitor-section="kpis"]';
    assert.equal(element('#monitorDisplay').open, true);
    assert.equal(element(kpis).checked, true);

    await change(kpis, false);
    assert.equal(window.document.documentElement.dataset.monitorHidden, 'kpis');
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.stagePrefs')).hidden, ['kpis']);
    assert.equal(element('#stageLive-1').classList.contains('sl-hide-kpis'), true);

    await click('[data-view="panels-grid"]');
    assert.equal(element('#monitorDisplay').open, false);
    assert.equal(element(kpis).checked, false);
    await click('#monitorDisplay summary');
    await change(kpis, true);
    assert.equal(window.document.documentElement.dataset.monitorHidden, '');
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.stagePrefs')).hidden, []);
});

test('maximiza pelo cabeçalho e permite ocultar e restaurar os controles da Grade', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('[data-view="grid"]');
    const maxSelector = '#wv-slot-2 [data-slot-act="max"]';
    const max = element(maxSelector);
    assert.equal(max.closest('.wv-options'), null);
    await click(maxSelector);
    assert.equal(max.getAttribute('aria-pressed'), 'true');
    assert.ok(element('#wv-slot-1').classList.contains('grid-hidden'));
    await click(maxSelector);
    assert.equal(max.getAttribute('aria-pressed'), 'false');
    assert.ok(!element('#wv-slot-1').classList.contains('grid-hidden'));

    await click('#monitorDisplay summary');
    await change('[data-hub-region="actions"]', false);
    assert.ok(window.document.documentElement.hasAttribute('data-hide-grid-actions'));
    await change('[data-hub-region="topbar"]', false);
    assert.ok(element('#hubTopbar').hidden);
    await change('[data-hub-region="windowbar"]', false);
    assert.ok(element('#windowBar').hidden);
    assert.ok(!element('#windowBarRestore').hidden);
    assert.equal(window.document.activeElement, element('#btnRestoreWindowBar'));
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.hiddenInterface')), ['actions', 'topbar', 'windowbar']);

    await click('#btnRestoreWindowBar');
    assert.ok(!element('#windowBar').hidden);
    assert.ok(element('#windowBarRestore').hidden);
    assert.equal(window.document.activeElement, element('#monitorDisplay summary'));
    await click('#monitorDisplay summary');
    await change('[data-hub-region="topbar"]', true);
    await change('[data-hub-region="actions"]', true);
    assert.ok(!element('#hubTopbar').hidden);
    assert.ok(!window.document.documentElement.hasAttribute('data-hide-grid-actions'));
});

test('a faixa compacta de PvP aparece e some com a fila mesmo quando o PR fica igual', async (t) => {
    const accounts = savedAccounts();
    accounts[1].gameIntel = { pvpMeta: { rankIntel: { pr: 1759, inQueue: false }, monitor: { rankLabel: 'diamante', queued: false } } };
    const { element, click, waitFor, snapshots } = await mountHub(t, accounts);
    await click('#btnToggleEmbedded');
    await click('[data-view="grid"]');
    await click('#btnGridSummaryDensity');
    const summary = element('#wv-summary-1');
    assert.equal(summary.hidden, false);
    assert.equal(summary.dataset.sumDensity, 'full');
    assert.equal(summary.querySelector('.wv-sum-pvp'), null);

    snapshots[1].gameIntel.pvpMeta.rankIntel.inQueue = true;
    await waitFor(() => summary.querySelector('.wv-sum-pvp'), 'faixa exibida ao entrar na fila');
    const strip = summary.querySelector('.wv-sum-pvp');
    assert.match(strip.textContent, /diamante.*1\.759 PR.*Na fila/s);
    assert.doesNotMatch(strip.textContent, /sem partidas/);
    assert.equal(strip.querySelector('.pvp-row'), null);

    snapshots[1].gameIntel.pvpMeta.rankIntel.inQueue = false;
    await waitFor(() => !summary.querySelector('.wv-sum-pvp'), 'faixa removida ao sair da fila');
});

test('Visão geral e Grade mostram o mesmo resumo de hunt, Pokémon e objetivo para a conta', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'connected';
    fixture[1].trainer.huntName = 'Rota 7';
    fixture[1].activePokemon = { speciesId: 25, name: 'Pikachu', level: 31 };
    fixture[1].collection = { mode: 'topcatch' };
    fixture[1].stats = { captures: 18 };
    const { element, click } = await mountHub(t, fixture);
    const summary = element('#overviewSummary');
    const summaryValues = Array.from(summary.querySelectorAll('dd'), (term) => term.textContent);
    assert.deepEqual(summaryValues, ['Farmando', 'Rota 7', 'Pikachu · Nv 31', '18 capturas na sessão']);
    await click('[data-view="grid"]');
    const gradeSummary = element('#stageLive-1 .sl-account-summary');
    assert.equal(gradeSummary.textContent, summary.textContent);
});

test('controles de mover reordenam os cartões e os transferem entre colunas', async (t) => {
    const { element, click, change } = await mountHub(t);
    const overview = element('#tab-overview');
    const cardSelector = '#tab-overview > [data-card="poke"]';
    const card = element(cardSelector);
    const currentOrder = () => Array.from(overview.querySelectorAll(':scope > [data-card]'), (item) => item.dataset.card);
    assert.equal(currentOrder()[0], 'poke');
    await click(`${cardSelector} .card-move summary`);
    await click(`${cardSelector} [data-card-act="down"]`);
    assert.equal(currentOrder()[1], 'poke');
    await click(`${cardSelector} [data-card-act="up"]`);
    assert.equal(currentOrder()[0], 'poke');

    await click('[data-view="panel-only"]');
    const column = element(`${cardSelector} [data-card-column]`);
    assert.equal(column.hidden, false);
    await change(`${cardSelector} [data-card-column]`, 'activity');
    assert.ok(card.closest('.dock-extra-cards'));
    assert.equal(column.value, 'activity');
    await change('.dock-extra-cards [data-card="poke"] [data-card-column]', 'overview');
    assert.equal(card.parentElement, overview);
});

test('Configurações devolve à coluna de Atividade o cartão de preferências que foi movido', async (t) => {
    const { element, click, change } = await mountHub(t);
    await click('[data-view="panel-only"]');
    const prefs = element('#tab-automation [data-card="prefs"]');
    await change('#tab-automation [data-card="prefs"] [data-card-column]', 'activity');
    assert.ok(prefs.closest('.dock-extra-cards'));

    await click('#btnSettings');
    await click('[data-settings-group="purchases"]');
    assert.equal(prefs.parentElement, element('#automationSettingsBody'));
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    assert.ok(prefs.closest('.dock-extra-cards'));
    assert.equal(prefs.querySelector('[data-card-column]').value, 'activity');
});
