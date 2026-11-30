import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const script = readFileSync(new URL('../src/electron/search-picker.js', import.meta.url), 'utf8');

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
