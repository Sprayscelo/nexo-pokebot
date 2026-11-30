import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const window = {};
runInNewContext(readFileSync(new URL('../src/electron/game-viewport.js', import.meta.url), 'utf8'), { window });
const getViewport = window.nexoGameViewport;

test('layout automático alterna por tela preenchendo a largura disponível', () => {
    const narrow = getViewport(640, 650, 70);
    const wide = getViewport(800, 650, 70);
    assert.equal(narrow.mobile, true);
    assert.equal(wide.mobile, false);
    assert.equal(narrow.scroll, false);
    assert.equal(wide.scroll, false);
    assert.equal(narrow.width, 640);
    assert.equal(wide.width, 800);
    assert.equal(getViewport(800, 0, 70), null);
});

test('escolher outro zoom muda a escala sem tirar a interface do modo celular', () => {
    const smallZoom = getViewport(1300, 350, 50, 'mobile');
    const normalZoom = getViewport(1300, 350, 100, 'mobile');
    assert.equal(smallZoom.zoom, 0.5);
    assert.equal(normalZoom.zoom, 1);
    assert.equal(smallZoom.mobile, true);
    assert.equal(normalZoom.mobile, true);
    assert.equal(smallZoom.width, 1300);
    assert.equal(normalZoom.width, 1300);
});

test('layout PC explícito preserva o zoom e permite rolagem quando necessário', () => {
    const viewport = getViewport(800, 330, 100, 'desktop');
    assert.equal(viewport.zoom, 1);
    assert.ok(viewport.width > 1100);
    assert.equal(viewport.scroll, true);
    const smaller = getViewport(800, 330, 70, 'desktop');
    assert.equal(smaller.zoom, 0.7);
    assert.equal(smaller.width, 800);
    assert.equal(smaller.scroll, false);
});

test('zoom automático adapta a escala à altura de cada tela', () => {
    assert.equal(getViewport(900, 300, 0).zoom, 0.6);
    assert.equal(getViewport(900, 650, 0).zoom, 0.95);
    assert.equal(getViewport(900, 900, 0).zoom, 1);
});
