import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = (name) => readFileSync(new URL('../src/electron/' + name, import.meta.url), 'utf8');

test('O sino recebe eventos do renderer mesmo com o aviso flutuante desligado', () => {
    const renderer = source('renderer.js');
    const calls = [];
    const context = {
        toastsEnabled: false,
        soundCfg: { events: { accWarn: { toast: false } } },
        toastVisualMeta: () => ({}),
        hubHook: (hook, data) => calls.push([hook, { ...data }])
    };
    runInNewContext(renderer.slice(renderer.indexOf('function showToast('), renderer.indexOf('function shouldNotifyDrop(')), context);

    context.showToast({ event: 'accWarn', text: 'Aviso da conta', account: 2 });
    assert.deepEqual(calls, [['bellFromToast', { event: 'accWarn', text: 'Aviso da conta', account: 2 }]]);

    calls.length = 0;
    context.showToast({ title: 'Jornada PokeNex', text: 'Alerta do piloto' });
    assert.deepEqual(calls.map(([hook]) => hook), ['recordEvent']);
});

test('O preload mantém eventos do sino, estado e alertas da Jornada em canais separados', () => {
    const ipcRenderer = new EventEmitter();
    let bridge;
    const contextBridge = {
        exposeInMainWorld(key, value) {
            assert.equal(key, 'pokeHub');
            bridge = value;
        }
    };
    runInNewContext(source('preload.cjs'), { require: () => ({ contextBridge, ipcRenderer }) });
    const bell = [];
    const states = [];
    const alerts = [];
    const stopBell = bridge.onBellEvent((data) => bell.push(data));
    const stopState = bridge.onJornadaState((data) => states.push(data));
    const stopAlert = bridge.onJornadaAlert((data) => alerts.push(data));
    const routes = [
        ['hub:bell-event', { event: 'capture', account: 2 }, bell],
        ['hub:jornada-state', { linked: true }, states],
        ['hub:jornada-alert', { text: 'Alerta do piloto' }, alerts]
    ];
    for (const [channel, data] of routes) ipcRenderer.emit(channel, {}, data);
    for (const [, data, received] of routes) assert.deepEqual(received, [data]);

    stopBell();
    stopState();
    stopAlert();
    for (const [channel] of routes) assert.equal(ipcRenderer.listenerCount(channel), 0);
});
