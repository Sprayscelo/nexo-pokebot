import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const script = readFileSync(new URL('../src/electron/search-picker.js', import.meta.url), 'utf8');

test('a primeira letra já sugere nomes com esse início e mantém a busca por trecho a partir de duas letras', () => {
    const dom = new JSDOM('<input list="options"><datalist id="options"></datalist>', { runScripts: 'outside-only' });
    try {
        const { window } = dom;
        window.eval(script);
        const input = window.document.querySelector('input');
        const rows = [
            { id: 1, name: 'Caverna Lunar', label: 'Caverna Lunar (Nv 20)' },
            { id: 2, name: 'Árvore', label: 'Árvore (Nv 30)' },
            { id: 3, name: 'Abra', label: '★ Abra (Nv 40)' },
        ];
        window.nexoSearchPicker.update(input, rows, 1);
        const type = (text) => {
            input.value = text;
            input.dispatchEvent(new window.Event('input'));
            return Array.from(input.list.options, (option) => option.value);
        };
        assert.deepEqual(type('a'), ['Árvore (Nv 30)', '★ Abra (Nv 40)']);
        assert.deepEqual(type('ar'), ['Árvore (Nv 30)', 'Caverna Lunar (Nv 20)']);
        assert.equal(input.value, 'ar');
        assert.deepEqual(type(''), rows.map(({ label }) => label));
    } finally {
        dom.window.close();
    }
});

test('busca digitável aceita nomes sem acento, preserva a escolha por ID e exige desambiguação', () => {
    const dom = new JSDOM('<input id="search" list="options"><datalist id="options"></datalist>', { runScripts: 'outside-only' });
    try {
        const { window } = dom;
        window.eval(script);
        const input = window.document.querySelector('input');
        const picker = window.nexoSearchPicker;
        const rows = [
            { id: 'caverna', name: 'Caverna de Gelo', label: 'Caverna de Gelo (Nv 60)' },
            { id: 'centro', name: 'Floresta Élfica', label: 'Floresta Élfica (Nv 20)' },
            { id: 'sul', name: 'Floresta Élfica', label: 'Floresta Élfica (Nv 20)' },
        ];
        picker.update(input, rows, 'caverna');
        assert.equal(input.value, rows[0].label);

        input.value = 'floresta elfica';
        assert.equal(picker.value(input), '');
        input.value = 'Floresta Élfica (Nv 20) (#sul)';
        assert.equal(picker.value(input), 'sul');
        picker.update(input, rows.map((row) => ({ ...row, label: row.label.replace('Nv 20', 'Nv 21') })));
        assert.equal(input.value, 'Floresta Élfica (Nv 21) (#sul)');

        input.focus();
        input.value = 'gelo';
        picker.update(input, rows);
        assert.equal(input.value, 'gelo');
        assert.equal(picker.value(input, true), 'caverna');
        assert.equal(input.value, rows[0].label);
    } finally {
        dom.window.close();
    }
});
