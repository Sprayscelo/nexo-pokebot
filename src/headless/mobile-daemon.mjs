// Daemon Mobile (Android/Termux e PWA): roda as 4 contas em 1 processo Node + servidor LAN/PWA.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareDataRoot } from './data-dir.mjs';
import { startMultiAccountDaemon } from './multi-daemon.mjs';
import { createMobileSyncServer, importSyncBundle } from './mobile-sync.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');

/**
 * Interpreta argumentos de linha de comando do daemon mobile.
 * @param {string[]} argv Lista de argumentos (process.argv.slice(2)).
 * @param {object} [env] Variaveis de ambiente.
 * @returns {{ autoStart: boolean, pullOnBoot: boolean, pausePcOnPull: boolean, port: number, explicitPort: boolean, host: string, dataDir: string|null }}
 */
export function parseMobileDaemonArgs(argv = [], env = process.env) {
    let autoStart = true;
    let pullOnBoot = false;
    let pausePcOnPull = true;
    let port = Number(env.NEXO_MOBILE_PORT) || 17899;
    let explicitPort = false;
    let host = String(env.NEXO_MOBILE_HOST || '0.0.0.0').trim() || '0.0.0.0';
    let dataDir = null;

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--no-autostart') {
            autoStart = false;
        } else if (arg === '--pull-on-boot') {
            pullOnBoot = true;
        } else if (arg === '--no-pause-pc') {
            pausePcOnPull = false;
        } else if (arg === '--port' && argv[i + 1]) {
            const parsed = Number(argv[++i]);
            if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
                port = parsed;
                explicitPort = true;
            }
        } else if (arg === '--host' && argv[i + 1]) {
            host = String(argv[++i]).trim() || host;
        } else if (arg === '--data-dir' && argv[i + 1]) {
            dataDir = resolve(argv[++i]);
        }
    }

    return { autoStart, pullOnBoot, pausePcOnPull, port, explicitPort, host, dataDir };
}

/**
 * Puxa automaticamente as sessoes, tokens de lives e configuracoes do PC pareado durante o boot mobile.
 * @param {object} params Mapa de contas, dataRoot, pausePc e logger.
 * @returns {Promise<{ ok: boolean, imported?: number[], started?: number[], error?: string }>}
 */
export async function pullFromSavedPeerOnBoot({ controllersMap, dataRoot, pausePc = true, log = () => {} } = {}) {
    const peerPath = join(resolve(dataRoot || process.cwd()), '.pokebot-mobile-peer.json');
    if (!existsSync(peerPath)) {
        return { ok: false, error: 'Nenhum PC pareado em .pokebot-mobile-peer.json.' };
    }
    let peer;
    try {
        peer = JSON.parse(readFileSync(peerPath, 'utf8'));
    } catch {
        return { ok: false, error: 'Arquivo de pareamento .pokebot-mobile-peer.json invalido.' };
    }
    if (!peer?.url || !peer?.token) {
        return { ok: false, error: 'Dados do PC pareado incompletos.' };
    }

    try {
        const resp = await fetch(`${String(peer.url).replace(/\/+$/, '')}/api/sync/handoff-out`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${peer.token}`,
            },
            body: JSON.stringify({ pauseSource: pausePc !== false, accounts: [1, 2, 3, 4] }),
            signal: AbortSignal.timeout(10_000),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.bundle) {
            const msg = data?.error || `HTTP ${resp.status}`;
            log(`[Nexo PokeBot Mobile] Nao foi possivel puxar sessoes do PC agora (${msg}).`);
            return { ok: false, error: msg };
        }
        const imported = importSyncBundle(controllersMap, data.bundle, {
            accounts: [1, 2, 3, 4],
            overwriteConfig: true,
            autoStart: pausePc !== false,
            log,
        });
        if (imported.ok) {
            log(`[Nexo PokeBot Mobile] Sessoes sincronizadas do PC: contas [${imported.imported.join(', ') || 'nenhuma'}].`);
        }
        return imported;
    } catch (err) {
        const msg = err?.message || String(err);
        log(`[Nexo PokeBot Mobile] PC inacessivel na rede local no boot (${msg}).`);
        return { ok: false, error: msg };
    }
}

function tryOpenTermuxBrowser(url, env = process.env) {
    if (!env?.TERMUX_VERSION || !url) return;
    try {
        execFileSync('command', ['-v', 'termux-open-url'], { stdio: 'ignore', shell: true });
        const child = spawn('termux-open-url', [url], { detached: true, stdio: 'ignore' });
        child.unref();
    } catch {
        // termux-open-url nao instalado ou ambiente fora do Termux
    }
}

/**
 * Sobe o daemon multi-contas headless + servidor HTTP PWA/Sync mobile.
 * @param {object} [options] Configuracoes de inicializacao.
 * @returns {Promise<{ daemon: object, syncServer: object, dataRoot: string, pairing: object, pullResult: object|null, close: () => Promise<void> }>}
 */
export async function startMobileDaemon(options = {}) {
    if (typeof WebSocket !== 'function') {
        throw new Error('Este Nexo PokeBot Mobile requer Node.js 22 ou superior (WebSocket nativo).');
    }

    const logger = options.log || ((msg) => console.log(msg));
    const env = options.env || process.env;
    const dataEnv = options.dataDir ? { ...env, NEXO_DATA_DIR: options.dataDir } : env;
    const { dataRoot } = prepareDataRoot({
        legacyRoot: options.legacyRoot || REPO_ROOT,
        env: dataEnv,
        log: logger,
    });

    const daemon = await startMultiAccountDaemon({
        rootDir: dataRoot,
        autoStart: options.autoStart !== false,
        useExistingBrowser: false,
        enableBrowserProfilePicker: false,
        disableBrowserProfileSync: true,
        autoLoginOnMissingSession: false,
        port: options.accountPort ?? undefined,
        log: logger,
    });

    const host = String(options.host || env.NEXO_MOBILE_HOST || '0.0.0.0').trim() || '0.0.0.0';
    const requestedPort = options.port !== undefined ? Number(options.port) : (Number(env.NEXO_MOBILE_PORT) || 17899);

    let syncServer;
    try {
        syncServer = await createMobileSyncServer({
            getControllers: () => daemon.accounts,
            role: 'mobile',
            host,
            port: requestedPort,
            dataRoot,
            log: logger,
        });
    } catch (err) {
        if (err?.code === 'EADDRINUSE' && !options.explicitPort) {
            syncServer = await createMobileSyncServer({
                getControllers: () => daemon.accounts,
                role: 'mobile',
                host,
                port: 0,
                dataRoot,
                log: logger,
            });
        } else {
            await daemon.close();
            throw err;
        }
    }

    let pullResult = null;
    if (options.pullOnBoot) {
        pullResult = await pullFromSavedPeerOnBoot({
            controllersMap: daemon.accounts,
            dataRoot,
            pausePc: options.pausePcOnPull !== false,
            log: logger,
        });
    }

    const pairing = syncServer.getPairingInfo();
    if (options.pullOnBoot && pullResult?.ok && options.openBrowser !== false) {
        tryOpenTermuxBrowser(pairing.localUrl, env);
    }

    const close = async () => {
        await syncServer.close().catch(() => {});
        await daemon.close().catch(() => {});
    };

    return { daemon, syncServer, dataRoot, pairing, pullResult, close };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
    const parsed = parseMobileDaemonArgs(process.argv.slice(2), process.env);
    const instance = await startMobileDaemon(parsed);
    const { pairing } = instance;

    console.log('');
    console.log('=====================================================');
    console.log(' Nexo PokeBot Mobile (Modo Android / Termux / PWA)');
    console.log('=====================================================');
    if (instance.pullResult?.ok) {
        console.log(` Sessoes puxadas do PC:   contas [${(instance.pullResult.imported || []).join(', ') || 'nenhuma'}]`);
    }
    console.log(` URL local (no celular):  ${pairing.localUrl}`);
    console.log(` URL na rede Wi-Fi (LAN): ${pairing.lanUrl}`);
    if (pairing.lanUrls.length > 1) {
        console.log(` Outros IPs LAN:          ${pairing.lanUrls.slice(1).join(', ')}`);
    }
    console.log(` PIN de pareamento:       ${pairing.pin}`);
    console.log(` Pasta de dados:          ${instance.dataRoot}`);
    console.log('-----------------------------------------------------');
    console.log(' Lembrete Android:');
    console.log(' - Mantenha o termux-wake-lock ativo (o script termux-start.sh ativa automaticamente).');
    console.log(' - Desative a otimizacao de bateria para o Termux ("Sem restricoes") nas configuracoes do Android.');
    console.log(' - Pressione Ctrl+C para pausar e encerrar todas as contas com seguranca.');
    console.log('=====================================================');
    console.log('');

    let exiting = false;
    const shutdown = async () => {
        if (exiting) return;
        exiting = true;
        console.log('\n[Nexo PokeBot Mobile] Encerrando contas e servidor...');
        await instance.close();
        process.exit(0);
    };
    process.on('SIGINT', () => void shutdown());
    process.on('SIGTERM', () => void shutdown());
}
