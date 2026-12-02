// Daemon Mobile (Android/Termux e PWA): roda as 4 contas em 1 processo Node + servidor LAN/PWA.
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareDataRoot } from './data-dir.mjs';
import { startMultiAccountDaemon } from './multi-daemon.mjs';
import { createMobileSyncServer } from './mobile-sync.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');

/**
 * Interpreta argumentos de linha de comando do daemon mobile.
 * @param {string[]} argv Lista de argumentos (process.argv.slice(2)).
 * @param {object} [env] Variaveis de ambiente.
 * @returns {{ autoStart: boolean, port: number, explicitPort: boolean, host: string, dataDir: string|null }}
 */
export function parseMobileDaemonArgs(argv = [], env = process.env) {
    let autoStart = true;
    let port = Number(env.NEXO_MOBILE_PORT) || 17899;
    let explicitPort = false;
    let host = String(env.NEXO_MOBILE_HOST || '0.0.0.0').trim() || '0.0.0.0';
    let dataDir = null;

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--no-autostart') {
            autoStart = false;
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

    return { autoStart, port, explicitPort, host, dataDir };
}

/**
 * Sobe o daemon multi-contas headless + servidor HTTP PWA/Sync mobile.
 * @param {object} [options] Configuracoes de inicializacao.
 * @returns {Promise<{ daemon: object, syncServer: object, dataRoot: string, pairing: object, close: () => Promise<void> }>}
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

    const pairing = syncServer.getPairingInfo();
    const close = async () => {
        await syncServer.close().catch(() => {});
        await daemon.close().catch(() => {});
    };

    return { daemon, syncServer, dataRoot, pairing, close };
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
