import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createJornadaPilot, createJornadaStorage } from '../src/electron/jornada-link.mjs';

const TOKEN_A = 'pnxn_0123456789abcdef_' + 'A'.repeat(43);
const TOKEN_B = 'pnxn_1234567890abcdef_' + 'B'.repeat(43);
const ORIGIN = 'https://jornada.example';
const ALERT = (id, extra = {}) => ({ id, type: 'shiny_trace', name: 'Caterpie', ...extra });
const dto = ({ scope = 'vinculo-opaco-a', version = 1, alerts = [], name = 'Caterpie' } = {}) => ({
    ok: true, vinculo: scope, version, lastSettledAt: 1000,
    idle: { active: true, huntName: name, cycleId: 'ciclo-interno', startedAt: 0,
        rounds: 2, catches: 1, shinies: 0, coins: 6, xp: 4, stopReason: null, alerts }
});
const mockStorage = (directory, overrides = {}) => createJornadaStorage({
    directory,
    safeStorage: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptString: (value) => Buffer.from(Buffer.from(value).toString('base64')),
        decryptString: (bytes) => Buffer.from(bytes.toString(), 'base64').toString(),
        ...overrides
    }
});
function sandbox(t) {
    const folder = mkdtempSync(join(tmpdir(), 'nexo-pilot-test-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    return folder;
}
async function openHttp(t, dispatch) {
    const server = createServer(dispatch);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return 'http://127.0.0.1:' + server.address().port;
}

test('GET isolado usa bearer, guarda só ciphertext e não repete alertas após falha/reinício', async (t) => {
    const directory = sandbox(t);
    const storage = mockStorage(directory);
    const notices = [];
    const reads = [];
    let current = dto({ alerts: [ALERT('antigo')] });
    let unavailable = false;
    const fetchImpl = async (url, request) => {
        reads.push({ url, request });
        if (unavailable) throw new Error('Transporte indisponível.');
        return Response.json(current);
    };
    const first = createJornadaPilot({ storage, fetchImpl, onAlert: (notice) => notices.push(notice) });
    const bound = await first.connect({ origin: ORIGIN + '/', token: TOKEN_A });
    assert.equal(bound.status, 'conectado');
    assert.equal(bound.stored, true);
    assert.equal(reads[0].url, ORIGIN + '/api/nexo/jornada');
    assert.equal(reads[0].request.method, 'GET');
    assert.equal(reads[0].request.headers.Authorization, 'Bearer ' + TOKEN_A);
    assert.equal(reads[0].request.credentials, 'omit');
    assert.equal(reads[0].request.redirect, 'error');
    assert.deepEqual(notices, [], 'Histórico inicial é consumido silenciosamente.');
    assert.doesNotMatch(JSON.stringify(bound), /pnxn_|vinculo-opaco|ciclo-interno/);
    assert.equal(readFileSync(join(directory, 'nexo-jornada-vinculo.enc'), 'utf8').includes(TOKEN_A), false);

    current = dto({ version: 2, alerts: [ALERT('antigo'), ALERT('novo')] });
    await first.refresh();
    assert.equal(notices.length, 1);
    unavailable = true;
    assert.equal((await first.refresh()).status, 'indisponivel');
    unavailable = false;
    await first.refresh();
    assert.equal(notices.length, 1);
    first.close();

    const cursor = readFileSync(join(directory, 'nexo-jornada-alertas.json'), 'utf8');
    assert.doesNotMatch(cursor, /pnxn_|jornada\.example|vinculo-opaco|antigo|novo/);
    current = dto({ version: 3, alerts: [ALERT('antigo'), ALERT('novo'), ALERT('durante-reinicio')] });
    const restored = createJornadaPilot({ storage, fetchImpl, onAlert: (notice) => notices.push(notice) });
    assert.equal((await restored.restore()).status, 'conectado');
    assert.equal(notices.length, 2, 'Só o ID novo após o reinício gera alerta.');
    assert.equal((await restored.connect({ origin: ORIGIN, token: TOKEN_B })).status, 'conectado');
    assert.equal(notices.length, 2, 'Nova credencial é uma vinculação sem anúncio do histórico.');
    current = dto({ version: 4, alerts: [ALERT('novo-token')] });
    await restored.refresh();
    assert.equal(notices.length, 3);
});

test('origens e tokens inválidos não saem e um redirecionamento nunca encaminha o bearer', async (t) => {
    const directory = sandbox(t);
    const storage = mockStorage(directory);
    let targetRequests = 0;
    let sourceRequests = 0;
    const target = await openHttp(t, (_req, res) => {
        targetRequests++;
        res.end();
    });
    const source = await openHttp(t, (req, res) => {
        sourceRequests++;
        assert.equal(req.url, '/api/nexo/jornada');
        assert.equal(req.headers.authorization, 'Bearer ' + TOKEN_A);
        res.writeHead(302, { Location: target + '/outro' }).end();
    });
    const strict = createJornadaPilot({ storage });
    for (const input of [
        { origin: source, token: TOKEN_A }, { origin: ORIGIN + '/outro', token: TOKEN_A },
        { origin: 'https://nome:senha@jornada.example', token: TOKEN_A },
        { origin: ORIGIN + '?ref=outra', token: TOKEN_A }, { origin: ORIGIN, token: 'pnxd_nao_e_credencial' }
    ]) assert.equal((await strict.connect(input)).inputInvalid, true);
    assert.equal(sourceRequests, 0);
    const local = createJornadaPilot({ storage, allowLoopback: true });
    const state = await local.connect({ origin: source, token: TOKEN_A });
    assert.equal(state.status, 'indisponivel');
    assert.equal(sourceRequests, 1);
    assert.equal(targetRequests, 0);
    assert.equal(storage.readLink(), null);
});

test('desvincular e trocar conta abortam e descartam respostas tardias, mesmo sem cooperação do transporte', async (t) => {
    const storage = mockStorage(sandbox(t));
    const answers = [];
    const notices = [];
    const fetchImpl = (_url, { signal }) => new Promise((resolve) => {
        answers.push({ signal, resolve });
    });
    const pilot = createJornadaPilot({ storage, fetchImpl, onAlert: (event) => notices.push(event) });
    const readingA = pilot.connect({ origin: ORIGIN, token: TOKEN_A });
    await Promise.resolve();
    assert.equal(pilot.unlink().status, 'desvinculado');
    assert.equal(answers[0].signal.aborted, true);
    answers[0].resolve(Response.json(dto({ alerts: [ALERT('tarde')] })));
    assert.equal((await readingA).status, 'desvinculado');
    assert.equal(storage.readLink(), null);

    const staleA = pilot.connect({ origin: ORIGIN, token: TOKEN_A });
    await Promise.resolve();
    const liveB = pilot.connect({ origin: ORIGIN, token: TOKEN_B });
    await Promise.resolve();
    assert.equal(answers[1].signal.aborted, true);
    answers[2].resolve(Response.json(dto({ scope: 'outra-conta', name: 'Weedle' })));
    assert.equal((await liveB).snapshot.idle.huntName, 'Weedle');
    answers[1].resolve(Response.json(dto({ version: 900, name: 'Nome da conta anterior', alerts: [ALERT('atrasado')] })));
    assert.equal((await staleA).snapshot.idle.huntName, 'Weedle');
    assert.equal(pilot.get().snapshot.idle.huntName, 'Weedle');
    assert.equal(storage.readLink().token, TOKEN_B);
    assert.deepEqual(notices, []);
});

test('vínculo sem chave de sistema fica volátil e credencial revogada não é consultada de novo', async (t) => {
    const dir = sandbox(t);
    const storage = mockStorage(dir, {
        getSelectedStorageBackend: () => 'basic_text',
        encryptString: () => assert.fail('Não deve cifrar com o fallback básico.')
    });
    let revoke = false;
    let polls = 0;
    const fetchImpl = async () => {
        polls++;
        return revoke ? new Response(null, { status: 401 })
            : Response.json({ ok: true, vinculo: 'vinculo-novo', version: null, lastSettledAt: null, idle: null });
    };
    const pilot = createJornadaPilot({ storage, fetchImpl });
    const state = await pilot.connect({ origin: ORIGIN, token: TOKEN_A });
    assert.equal(state.status, 'conectado');
    assert.equal(state.stored, false);
    assert.deepEqual(state.snapshot, { version: null, lastSettledAt: null, idle: null });
    assert.ok(readdirSync(dir).every((file) => !file.endsWith('.enc')));
    const restored = createJornadaPilot({ storage, fetchImpl });
    assert.equal((await restored.restore()).status, 'desvinculado');

    revoke = true;
    assert.equal((await pilot.refresh()).status, 'credencial-invalida');
    assert.equal((await pilot.refresh()).status, 'credencial-invalida');
    assert.equal(polls, 2);
});

test('cursor é isolado por origem e um servidor não consegue ecoar o token no painel ou no alerta', async (t) => {
    const storage = mockStorage(sandbox(t));
    let data = dto({ alerts: [ALERT('colisao')] });
    const notices = [];
    const pilot = createJornadaPilot({ storage, fetchImpl: async () => Response.json(data), onAlert: (notice) => notices.push(notice) });
    await pilot.connect({ origin: ORIGIN, token: TOKEN_A });
    await pilot.connect({ origin: 'https://outra-origem.example', token: TOKEN_A });
    data = dto({ version: 2, name: 'Pikachu ' + TOKEN_A,
        alerts: [ALERT('colisao'), ALERT('novo', { name: TOKEN_A })] });
    const state = await pilot.refresh();
    assert.equal(state.snapshot.idle.huntName, 'Pikachu');
    assert.equal(notices.length, 1);
    assert.doesNotMatch(JSON.stringify({ state, notices }), /pnxn_/);
    assert.equal(storage.readCursors().length, 2);
});
