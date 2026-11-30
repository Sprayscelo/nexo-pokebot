// Modo "otimizado" do /hunt: melhor XP/h junto com a maior captura/h.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOptimizedRanking, describeHuntGuide, OPTIMIZED_METRIC } from '../src/headless/hunt-guide.mjs';
import { selectObjectiveHunt } from '../src/headless/protocol-engine.mjs';

const row = (slug, xpH, shinyH, extra = {}) => ({ slug, name: slug, level: 10, region: 'kanto', xpH, goldH: 0, shinyH, unsafe: false, value: xpH, ...extra });
const base = (ranked) => ({ slug: ranked[0].slug, name: ranked[0].name, pokemonId: 1, pokemonLevel: 50, ranked });

test('otimizado: vence quem é bom nas duas pontas, não só no XP', () => {
    const res = applyOptimizedRanking(base([
        row('so-xp', 1000, 10),
        row('so-captura', 100, 1000),
        row('equilibrado', 800, 800),
    ]));
    assert.equal(res.metric, OPTIMIZED_METRIC);
    assert.equal(res.slug, 'equilibrado');
    assert.equal(res.ranked[0].slug, 'equilibrado');
    assert.equal(res.ranked.length, 3);
    // 0,8 x 0,8 => 80 pontos
    assert.equal(Math.round(res.value), 80);
});

test('otimizado: pula mapa perigoso quando existe um seguro', () => {
    const res = applyOptimizedRanking(base([
        row('perigoso', 1000, 1000, { unsafe: true }),
        row('seguro', 500, 500),
    ]));
    assert.equal(res.slug, 'seguro');
    assert.equal(res.unsafe, false);
    assert.equal(res.ranked[0].slug, 'perigoso');
});

test('otimizado: sem Shiny/h em nenhum mapa cai para XP puro; sem XP não devolve nada', () => {
    const res = applyOptimizedRanking(base([row('a', 100, 0), row('b', 400, 0)]));
    assert.equal(res.slug, 'b');
    assert.equal(Math.round(res.value), 100);
    assert.equal(applyOptimizedRanking(base([row('a', 0, 5)])), null);
    assert.equal(applyOptimizedRanking({ ranked: [] }), null);
    assert.equal(applyOptimizedRanking(null), null);
});

test('otimizado: descrição mostra pontos, XP/h e captura em % do melhor', () => {
    const res = applyOptimizedRanking(base([row('equilibrado', 800, 800), row('x', 1000, 1000 * 0.5)]));
    const txt = describeHuntGuide(res, OPTIMIZED_METRIC);
    assert.match(txt, /otimizado \d+ pts/);
    assert.match(txt, /captura em \d+% do melhor/);
});

test('objetivo de coleção com foco otimizado ordena pela pontuação combinada', () => {
    const hunts = [
        { slug: 'h1', nome: 'H1', nivel: 10, especies: [{ pokeId: 1, pontos: 1 }] },
        { slug: 'h2', nome: 'H2', nivel: 10, especies: [{ pokeId: 2, pontos: 1 }] },
    ];
    const ranking = applyOptimizedRanking(base([row('h1', 1000, 10), row('h2', 700, 700)])).ranked;
    const decision = selectObjectiveHunt({
        mode: 'pokedex',
        focus: OPTIMIZED_METRIC,
        hunts,
        trainerLevel: 50,
        activePokemonLevel: 50,
        capturedSet: new Set(),
        huntRanking: ranking,
    });
    assert.equal(decision.targetSlug, 'h2');
});
