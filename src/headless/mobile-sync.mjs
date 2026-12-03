// Camada de sincronizacao LAN/Local, instalacao direta no Android, autenticacao QR/PIN e handoff PC <-> Celular.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hostname, networkInterfaces } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { renderQrSvg } from './qr-svg.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const MOBILE_HUB_HTML_PATH = join(HERE, 'mobile-hub.html');
const ICON_PNG_PATH = join(REPO_ROOT, 'assets', 'nexo-pokebot-icon.png');
const PEER_FILENAME = '.pokebot-mobile-peer.json';
const PAIR_CODE_TTL_MS = 5 * 60_000;
const SETUP_CODE_TTL_MS = 10 * 60_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_LOCK_MS = 60_000;
const DEFAULT_ACCOUNTS = [1, 2, 3, 4];

const APP_VERSION = (() => {
    try {
        return String(JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).version || '1.0.26');
    } catch {
        return '1.0.26';
    }
})();

const SENSITIVE_OR_TRANSIENT_CONFIG_KEYS = new Set([
    'liveTwitchToken',
    'liveTwitchDeviceId',
    'liveKickToken',
    'browserProfile',
]);

function ipv4Priority(address) {
    if (address.startsWith('192.168.')) return 0;
    if (address.startsWith('10.')) return 1;
    if (address.startsWith('172.')) {
        const second = Number(address.split('.')[1]);
        if (second >= 16 && second <= 31) return 2;
    }
    if (address.startsWith('169.254.')) return 4;
    return 3;
}

/**
 * Lista os enderecos IPv4 nao internos da maquina ordenando faixas privadas LAN (RFC1918) primeiro.
 * @param {object} [ifaces] Mapa no formato os.networkInterfaces() (opcional para testes).
 * @returns {string[]} Enderecos IPv4 unicos ordenados por prioridade LAN.
 */
export function listLanIpv4Addresses(ifaces = networkInterfaces()) {
    const found = new Set();
    for (const entries of Object.values(ifaces || {})) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
            if (!entry || entry.internal) continue;
            if (entry.family !== 'IPv4' && entry.family !== 4) continue;
            if (typeof entry.address === 'string' && entry.address) {
                found.add(entry.address);
            }
        }
    }
    return [...found].sort((a, b) => {
        const pa = ipv4Priority(a);
        const pb = ipv4Priority(b);
        if (pa !== pb) return pa - pb;
        return a.localeCompare(b);
    });
}

function resolveController(controllersMap, account) {
    if (!controllersMap) return null;
    const raw = controllersMap instanceof Map
        ? (controllersMap.get(account) ?? controllersMap.get(Number(account)) ?? controllersMap.get(String(account)))
        : (controllersMap[account] ?? controllersMap[String(account)]);
    if (!raw || typeof raw !== 'object') return null;
    if (raw.controller && typeof raw.controller === 'object') return raw.controller;
    if (raw.instance?.controller && typeof raw.instance.controller === 'object') return raw.instance.controller;
    return raw;
}

function sanitizeConfig(cfg) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return null;
    const clean = {};
    for (const [k, v] of Object.entries(cfg)) {
        if (SENSITIVE_OR_TRANSIENT_CONFIG_KEYS.has(k)) continue;
        if (v !== undefined && typeof v !== 'function') {
            clean[k] = v;
        }
    }
    return clean;
}

function isRunningStatus(status) {
    return status === 'connected' || status === 'connecting' || status === 'bridge';
}

/**
 * Exporta um pacote portavel (sessoes PokeIdle, tokens Twitch/Kick e configuracoes seguras) das contas.
 * @param {Map|object} controllersMap Mapa de controladores das contas 1..4.
 * @param {object} [options] Origem ('pc' ou 'mobile') e lista de contas.
 * @returns {object} Pacote nexo-sync-v1 pronto para transporte ou backup JSON.
 */
export function exportSyncBundle(controllersMap, { source = 'pc', accounts = DEFAULT_ACCOUNTS } = {}) {
    const outAccounts = {};
    for (const acc of accounts) {
        const ctrl = resolveController(controllersMap, acc);
        if (!ctrl) continue;

        const rawSess = ctrl.getRawSession?.() || null;
        const session = rawSess?.token && rawSess?.nick
            ? {
                nick: String(rawSess.nick),
                token: String(rawSess.token),
                provedor: rawSess.provedor ?? null,
                dispositivo: rawSess.dispositivo ?? null,
            }
            : null;

        const rawLive = ctrl.getLiveCredentials?.() || null;
        const hasLive = Boolean(rawLive && (rawLive.twitchToken || rawLive.twitchDeviceId || rawLive.kickToken));
        const liveCredentials = hasLive
            ? {
                twitchToken: String(rawLive.twitchToken || ''),
                twitchDeviceId: String(rawLive.twitchDeviceId || ''),
                kickToken: String(rawLive.kickToken || ''),
            }
            : null;

        const snap = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false }) || null;
        const config = snap?.config ? sanitizeConfig(snap.config) : null;
        const wasRunning = isRunningStatus(snap?.status);

        if (session || liveCredentials || config) {
            outAccounts[acc] = {
                session,
                liveCredentials,
                config,
                wasRunning,
            };
        }
    }

    return {
        schema: 'nexo-sync-v1',
        exportedAt: Date.now(),
        source: String(source || 'pc'),
        accounts: outAccounts,
    };
}

/**
 * Importa um pacote nexo-sync-v1 para os controladores locais, aplicando config, sessao e tokens de live.
 * @param {Map|object} controllersMap Mapa de controladores das contas 1..4.
 * @param {object} bundle Pacote nexo-sync-v1 recebido do outro dispositivo.
 * @param {object} [options] Contas alvo, overwriteConfig, autoStart e logger.
 * @returns {{ ok: boolean, error?: string, imported: number[], skipped: number[], started: number[], errors: object[] }}
 */
export function importSyncBundle(controllersMap, bundle, { accounts = DEFAULT_ACCOUNTS, overwriteConfig = true, autoStart = false, log } = {}) {
    if (!bundle || typeof bundle !== 'object' || bundle.schema !== 'nexo-sync-v1' || !bundle.accounts || typeof bundle.accounts !== 'object') {
        return {
            ok: false,
            error: 'Bundle de sincronizacao invalido (schema esperado: nexo-sync-v1).',
            imported: [],
            skipped: [],
            started: [],
            errors: [{ account: null, error: 'Schema invalido' }],
        };
    }

    const imported = [];
    const skipped = [];
    const started = [];
    const errors = [];

    for (const acc of accounts) {
        const entry = bundle.accounts[acc] ?? bundle.accounts[String(acc)];
        const ctrl = resolveController(controllersMap, acc);
        if (!entry || typeof entry !== 'object' || !ctrl) {
            skipped.push(acc);
            continue;
        }

        let didImport = false;
        if (entry.config && typeof entry.config === 'object' && overwriteConfig) {
            const safePatch = sanitizeConfig(entry.config);
            if (safePatch && Object.keys(safePatch).length > 0) {
                ctrl.updateConfig?.(safePatch);
                didImport = true;
            }
        }

        if (entry.session?.token && entry.session?.nick) {
            const sessRes = ctrl.importSession?.(entry.session);
            if (sessRes && sessRes.ok === false) {
                errors.push({ account: acc, stage: 'session', error: sessRes.error || 'Erro ao importar sessao.' });
            } else {
                didImport = true;
            }
        }

        const live = entry.liveCredentials;
        if (live && typeof live === 'object' && (live.twitchToken || live.kickToken)) {
            const liveRes = ctrl.importLiveTokens?.(live);
            if (liveRes && liveRes.ok === false) {
                errors.push({ account: acc, stage: 'liveCredentials', error: liveRes.error || 'Erro ao importar tokens de live.' });
            } else {
                didImport = true;
            }
        }

        if (didImport) {
            imported.push(acc);
            log?.(`[mobile-sync] Conta ${acc} (${entry.session?.nick || 'config'}) importada.`);
        } else {
            skipped.push(acc);
        }

        const hasSessionNow = Boolean(entry.session?.token || ctrl.getRawSession?.()?.token);
        if (autoStart && hasSessionNow) {
            const startedOk = typeof ctrl.reconnect === 'function' ? ctrl.reconnect() : ctrl.start?.();
            if (startedOk !== false) {
                started.push(acc);
            }
        }
    }

    return { ok: true, imported, skipped, started, errors };
}

function digestToken(value) {
    return createHash('sha256').update(String(value || '')).digest();
}

function safeEqual(expected, received) {
    if (!expected || !received) return false;
    return timingSafeEqual(digestToken(expected), digestToken(received));
}

function generatePin() {
    const num = 100000 + (randomBytes(4).readUInt32BE(0) % 900000);
    return String(num);
}

function generatePairCode() {
    return randomBytes(12).toString('hex');
}

function generateSetupCode() {
    return randomBytes(5).toString('hex');
}

function generateBearerToken() {
    return randomBytes(24).toString('hex');
}

function resolveRequestOrigin(req, fallbackUrl) {
    const rawHost = String(req?.headers?.host || '').trim();
    if (/^[a-zA-Z0-9._-]+(:\d{1,5})?$/.test(rawHost)) {
        return `http://${rawHost}`;
    }
    return fallbackUrl;
}

function createTarHeader(entryPath, size, mtimeMs, isShell) {
    const hdr = Buffer.alloc(512, 0);
    const writeStr = (off, str, len) => {
        const buf = Buffer.from(String(str), 'utf8');
        buf.copy(hdr, off, 0, Math.min(len, buf.length));
    };
    const safeName = entryPath.replace(/\\/g, '/').slice(0, 99);
    writeStr(0, safeName, 100);
    writeStr(100, isShell ? '0000755\0' : '0000644\0', 8);
    writeStr(108, '0000000\0', 8);
    writeStr(116, '0000000\0', 8);
    writeStr(124, `${size.toString(8).padStart(11, '0')}\0`, 12);
    const sec = Math.max(0, Math.floor((Number(mtimeMs) || Date.now()) / 1000));
    writeStr(136, `${sec.toString(8).padStart(11, '0')}\0`, 12);
    writeStr(148, '        ', 8);
    hdr[156] = 0x30; // '0' regular file
    writeStr(257, 'ustar\0', 6);
    writeStr(263, '00', 2);

    let sum = 0;
    for (let i = 0; i < 512; i++) sum += hdr[i];
    writeStr(148, `${sum.toString(8).padStart(6, '0')}\0 `, 8);
    return hdr;
}

function collectRuntimeFiles(dirPath, rootDir, out) {
    if (!existsSync(dirPath)) return;
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
        if (entry.name.startsWith('.pokebot-') || entry.name === 'node_modules' || entry.name === '.git') continue;
        const full = join(dirPath, entry.name);
        if (entry.isDirectory()) {
            collectRuntimeFiles(full, rootDir, out);
        } else if (entry.isFile()) {
            out.push({
                full,
                rel: relative(rootDir, full).replace(/\\/g, '/'),
            });
        }
    }
}

/**
 * Empacota em .tar.gz apenas os arquivos leves do runtime Android (zero dados pessoais ou Electron).
 * @param {string} [rootDir=REPO_ROOT] Raiz do repositorio.
 * @returns {Buffer} Arquivo .tar.gz pronto para download via LAN e extracao no Termux.
 */
export function buildHeadlessTarGz(rootDir = REPO_ROOT) {
    const files = [];
    for (const fixedRel of ['package.json', 'assets/nexo-pokebot-icon.png', 'scripts/termux-start.sh']) {
        const full = join(rootDir, fixedRel);
        if (existsSync(full)) {
            files.push({ full, rel: fixedRel });
        }
    }
    collectRuntimeFiles(join(rootDir, 'src', 'headless'), rootDir, files);
    collectRuntimeFiles(join(rootDir, 'src', 'modules'), rootDir, files);

    const chunks = [];
    for (const item of files) {
        let data = readFileSync(item.full);
        const isShell = item.rel.endsWith('.sh');
        if (isShell) {
            data = Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
        }
        const st = statSync(item.full);
        chunks.push(createTarHeader(`nexo-pokebot/${item.rel}`, data.length, st.mtimeMs, isShell));
        chunks.push(data);
        const rem = data.length % 512;
        if (rem !== 0) {
            chunks.push(Buffer.alloc(512 - rem, 0));
        }
    }
    chunks.push(Buffer.alloc(1024, 0));
    return gzipSync(Buffer.concat(chunks), { level: 6 });
}

function escapeLandingHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function buildMobileLandingHtml({ valid, origin, setupCode, pairCode, deviceName }) {
    const installCmd = valid ? `curl -s ${origin}/s/${setupCode} | bash` : '';
    const remoteHref = valid ? `/?pair=${encodeURIComponent(pairCode)}` : '/';
    const safeCmdAttr = escapeLandingHtml(installCmd);
    const safeCmdJson = JSON.stringify(installCmd);
    const safeDev = escapeLandingHtml(deviceName || 'PC');

    return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#0b0c10" />
  <title>Nexo PokeBot - Celular</title>
  <style>
    :root{color-scheme:dark;--bg:#0b0c10;--card:#131823;--line:#243044;--txt:#e6edf3;--muted:#93a4bd;--pri:#0ea5e9;--ok:#10b981;}
    *{box-sizing:border-box}
    body{margin:0;padding:18px 16px 32px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--txt);line-height:1.45}
    .wrap{max-width:520px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
    .head{display:flex;align-items:center;gap:12px}
    .head img{width:42px;height:42px;border-radius:10px}
    .head h1{margin:0;font-size:1.15rem}
    .head p{margin:2px 0 0;font-size:.82rem;color:var(--muted)}
    .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px}
    .card h2{margin:0;font-size:1rem}
    .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.72rem;font-weight:700;background:rgba(16,185,129,.16);color:var(--ok);width:fit-content}
    .cmd{display:block;width:100%;padding:12px;border-radius:10px;background:#080a0f;border:1px solid var(--line);color:#7dd3fc;font-family:ui-monospace,monospace;font-size:.82rem;word-break:break-all;user-select:all}
    .btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;padding:12px 16px;border:0;border-radius:11px;font-size:.95rem;font-weight:700;text-decoration:none;cursor:pointer}
    .btn-pri{background:var(--pri);color:#04121d}
    .btn-ok{background:var(--ok);color:#031911}
    .btn-sec{background:#1c2536;color:var(--txt);border:1px solid var(--line)}
    .hint{margin:0;font-size:.83rem;color:var(--muted)}
    .status{font-size:.82rem;color:var(--ok);min-height:1.1em}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="head">
      <img src="/icon.png" alt="Nexo PokeBot" />
      <div>
        <h1>Nexo PokeBot Mobile</h1>
        <p>Conectado ao PC: ${safeDev}</p>
      </div>
    </div>
    ${valid ? `
    <div class="card">
      <span class="badge">RECOMENDADO: SEM DEPENDER DO PC</span>
      <h2>1. Instalar e rodar direto no Android</h2>
      <p class="hint">Baixa os arquivos direto deste PC (sem GitHub), pareia automaticamente e ja puxa suas 4 contas sem pedir PIN.</p>
      <a class="btn btn-sec" href="https://f-droid.org/pt_BR/packages/com.termux/" target="_blank" rel="noopener">Passo 1: Baixar Termux (F-Droid)</a>
      <code class="cmd" id="cmdBox">${safeCmdAttr}</code>
      <button type="button" class="btn btn-pri" id="btnCopyCmd">Passo 2: Copiar comando automatico</button>
      <div class="status" id="copyStatus"></div>
      <p class="hint">Depois abra o Termux, segure na tela -&gt; <b>Paste</b> e aperte Enter. Na proxima vez e so digitar <code>nexo</code>.</p>
    </div>
    <div class="card">
      <h2>2. So controlar o PC por aqui agora</h2>
      <p class="hint">Abre o painel ja logado neste navegador enquanto o farm continua rodando no PC.</p>
      <a class="btn btn-ok" href="${remoteHref}">Abrir Painel do PC agora</a>
    </div>` : `
    <div class="card">
      <h2>Codigo expirado ou ausente</h2>
      <p class="hint">No Hub do PC, clique em <b>Celular</b> -&gt; <b>Ligar servidor Celular</b> e aponte a camera para o QR Code novamente, ou entre com o PIN de 6 digitos abaixo.</p>
      <a class="btn btn-pri" href="/">Ir para tela de PIN</a>
    </div>`}
  </div>
  <script>
    var btn = document.getElementById('btnCopyCmd');
    if (btn) {
      btn.addEventListener('click', function () {
        var text = ${safeCmdJson};
        var st = document.getElementById('copyStatus');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            if (st) st.textContent = 'Copiado! Agora abra o Termux, cole e aperte Enter.';
          }).catch(function () {
            if (st) st.textContent = 'Segure o texto azul acima e toque em Copiar.';
          });
        } else if (st) {
          st.textContent = 'Segure o texto azul acima e toque em Copiar.';
        }
      });
    }
  </script>
</body>
</html>`;
}

function buildTermuxLanInstallScript({ origin, token, deviceName }) {
    const safeOrigin = String(origin || '').replace(/\/+$/, '');
    const peerObj = JSON.stringify({
        url: safeOrigin,
        token: String(token || ''),
        deviceName: String(deviceName || 'PC'),
        pairedAt: Date.now(),
    });
    const peerB64 = Buffer.from(peerObj, 'utf8').toString('base64');

    return [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        '',
        `PC_URL='${safeOrigin}'`,
        `NEXO_TOKEN='${token}'`,
        'INSTALL_DIR="$HOME/nexo-pokebot"',
        'TMP_TGZ="$(mktemp)"',
        'cleanup_tmp() { rm -f "$TMP_TGZ"; }',
        'trap cleanup_tmp EXIT',
        '',
        'echo "[Nexo PokeBot] Preparando ambiente no Android..."',
        'if command -v pkg >/dev/null 2>&1; then',
        '  NEED_PKG=0',
        '  if ! command -v node >/dev/null 2>&1; then',
        '    NEED_PKG=1',
        '  else',
        '    NODE_MAJ="$(node -p "process.versions.node.split(\'.\')[0]" 2>/dev/null || echo 0)"',
        '    if [ "$NODE_MAJ" -lt 22 ]; then NEED_PKG=1; fi',
        '  fi',
        '  if ! command -v curl >/dev/null 2>&1 || ! command -v tar >/dev/null 2>&1; then',
        '    NEED_PKG=1',
        '  fi',
        '  if [ "$NEED_PKG" -eq 1 ]; then',
        '    pkg update -y && pkg install -y nodejs-lts curl tar',
        '  fi',
        'fi',
        '',
        'echo "[Nexo PokeBot] Baixando bot direto do PC ($PC_URL)..."',
        'curl -fsSL -H "Authorization: Bearer $NEXO_TOKEN" "$PC_URL/api/setup/bundle.tar.gz" -o "$TMP_TGZ"',
        'mkdir -p "$HOME"',
        'tar -xzf "$TMP_TGZ" -C "$HOME"',
        'chmod +x "$INSTALL_DIR/scripts/termux-start.sh" 2>/dev/null || true',
        '',
        'BIN_DIR="${PREFIX:-$HOME/.local}/bin"',
        'mkdir -p "$BIN_DIR"',
        'cat > "$BIN_DIR/nexo" <<\'EOF\'',
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'exec bash "${NEXO_DIR:-$HOME/nexo-pokebot}/scripts/termux-start.sh" "$@"',
        'EOF',
        'chmod +x "$BIN_DIR/nexo"',
        '',
        'echo "[Nexo PokeBot] Gravando pareamento automatico com o PC..."',
        `NEXO_PEER_B64='${peerB64}' NEXO_INSTALL_DIR="$INSTALL_DIR" node --input-type=module -e '`,
        'import { mkdirSync, writeFileSync } from "node:fs";',
        'import { join } from "node:path";',
        'import { pathToFileURL } from "node:url";',
        'const mod = await import(pathToFileURL(join(process.env.NEXO_INSTALL_DIR, "src", "headless", "data-dir.mjs")).href);',
        'const root = mod.ensureDataRoot();',
        'mkdirSync(root, { recursive: true });',
        'const raw = Buffer.from(process.env.NEXO_PEER_B64, "base64").toString("utf8");',
        'writeFileSync(join(root, ".pokebot-mobile-peer.json"), raw, "utf8");',
        'console.log("[Nexo PokeBot] Pareado em " + root);',
        '\'',
        '',
        'echo "[Nexo PokeBot] Instalacao pronta! Puxando sessoes do PC e iniciando..."',
        'exec bash "$INSTALL_DIR/scripts/termux-start.sh" --pull-on-boot',
        '',
    ].join('\n');
}

function sendJson(res, statusCode, data) {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
    return new Promise((resolveBody, rejectBody) => {
        const chunks = [];
        let total = 0;
        let settled = false;
        req.on('data', (chunk) => {
            if (settled) return;
            total += chunk.length;
            if (total > maxBytes) {
                settled = true;
                rejectBody(new Error('Corpo da requisicao excedeu o limite permitido.'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (settled) return;
            settled = true;
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
                resolveBody({});
                return;
            }
            try {
                resolveBody(JSON.parse(raw));
            } catch {
                rejectBody(new Error('JSON invalido no corpo da requisicao.'));
            }
        });
        req.on('error', (err) => {
            if (settled) return;
            settled = true;
            rejectBody(err);
        });
    });
}

function isLoopbackLocalRequest(req) {
    const remote = String(req.socket?.remoteAddress || '');
    const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLoopback) return false;
    if (req.headers?.['x-forwarded-for'] || req.headers?.forwarded) return false;
    const hostHeader = String(req.headers?.host || '').trim();
    return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(hostHeader);
}

function extractRequestToken(req) {
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string') {
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (match && match[1]) return match[1].trim();
    }
    const headerToken = req.headers?.['x-nexo-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) {
        return headerToken.trim();
    }
    return '';
}

function normalizePeerUrl(rawUrl) {
    let clean = String(rawUrl || '').trim();
    if (!clean) throw new Error('Informe o endereco do dispositivo (ex.: http://192.168.1.50:17899).');
    if (!/^https?:\/\//i.test(clean)) clean = `http://${clean}`;
    const parsed = new URL(clean);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Endereco invalido: use http:// ou https://.');
    }
    return parsed.origin;
}

const SERVICE_WORKER_JS = `const CACHE_NAME = 'nexo-mobile-v1';
const APP_SHELL = ['/', '/manifest.webmanifest', '/icon.png'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/')) {
        event.respondWith(
            fetch(event.request).catch(() =>
                new Response(JSON.stringify({ ok: false, error: 'Daemon offline' }), {
                    status: 503,
                    headers: { 'Content-Type': 'application/json; charset=utf-8' },
                })
            )
        );
        return;
    }
    if (event.request.method !== 'GET') return;
    event.respondWith(
        fetch(event.request)
            .then((res) => {
                if (res && res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
                }
                return res;
            })
            .catch(() => caches.match(event.request).then((hit) => hit || caches.match('/')))
    );
});
`;

const MANIFEST_JSON = JSON.stringify({
    name: 'Nexo PokeBot',
    short_name: 'NexoBot',
    description: 'Hub multi-contas mobile para PokeIdle no Android/Termux e sincronizacao com PC.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0b0c10',
    theme_color: '#0ea5e9',
    icons: [
        {
            src: '/icon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
        },
    ],
});

const FALLBACK_MOBILE_HTML = `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nexo PokeBot Mobile</title></head>
<body style="font-family:system-ui,sans-serif;background:#0b0c10;color:#e6edf3;padding:24px">
<h1>Nexo PokeBot Mobile Hub</h1>
<p>Interface HTML nao encontrada em <code>src/headless/mobile-hub.html</code>. A API de sincronizacao esta ativa.</p>
</body>
</html>`;

async function executeControllerAction(ctrl, action, body = {}) {
    if (action === 'start' || action === 'reconnect') {
        const res = typeof ctrl.reconnect === 'function' ? ctrl.reconnect() : ctrl.start?.();
        return { ok: Boolean(res) };
    }
    if (action === 'pause') {
        await ctrl.pause?.();
        return { ok: true };
    }
    if (action === 'set-hunt') {
        return { ok: Boolean(ctrl.setHunt?.(body.slug)) };
    }
    if (action === 'go-center') {
        const res = typeof ctrl.triggerAction === 'function' ? ctrl.triggerAction('go-center') : ctrl.goCenter?.();
        return { ok: Boolean(res) };
    }
    if (action === 'cancel-pending-hunt') {
        const res = typeof ctrl.triggerAction === 'function'
            ? ctrl.triggerAction('cancel-pending-hunt')
            : ctrl.cancelPendingHunt?.();
        return { ok: Boolean(res) };
    }
    if (action === 'set-config') {
        ctrl.updateConfig?.(body.config || body);
        return { ok: true };
    }
    if (action === 'restock-now') {
        return { ok: Boolean(ctrl.triggerAction?.('restock')) };
    }
    if (action === 'claim-pass') {
        return { ok: Boolean(ctrl.triggerAction?.('pass')) };
    }
    if (action === 'roll-prey') {
        return { ok: Boolean(ctrl.triggerAction?.('prey')) };
    }
    if (action === 'heal-now') {
        return { ok: Boolean(ctrl.triggerAction?.('heal')) };
    }
    if (action === 'run-lives') {
        return { ok: Boolean(ctrl.triggerAction?.('run-lives')) };
    }
    if (action === 'refresh-lives') {
        return { ok: Boolean(ctrl.triggerAction?.('refresh-lives')) };
    }
    if (action === 'reset-stats') {
        return { ok: Boolean(ctrl.triggerAction?.('reset-stats')) };
    }
    if (action === 'refresh-topcatch') {
        return { ok: Boolean(ctrl.triggerAction?.('refresh-topcatch')) };
    }
    if (action === 'refresh-vote') {
        await ctrl.refreshVoteStatus?.({ force: true });
        return { ok: true };
    }
    if (action === 'login-twitch' || action === 'login-kick' || action === 'login-pokeidle') {
        const provider = action.replace('login-', '');
        return { ok: Boolean(ctrl.startLogin?.(provider, { interactive: body.interactive === true })) };
    }
    if (action === 'oauth-login') {
        return { ok: Boolean(ctrl.startLogin?.(body.provider)) };
    }
    if (action === 'import-session') {
        const res = ctrl.importSession?.(body.session || body);
        if (!res?.ok) {
            return { ok: false, statusCode: 400, error: res?.error || 'Sessao invalida.' };
        }
        return { ok: true };
    }
    if (action === 'import-live-tokens') {
        const res = ctrl.importLiveTokens?.(body.liveCredentials || body);
        if (!res?.ok) {
            return { ok: false, statusCode: 400, error: res?.error || 'Tokens invalidos.' };
        }
        return { ok: true };
    }
    if (ctrl.triggerAction?.(action, body.payload || body)) {
        return { ok: true };
    }
    return { ok: false, statusCode: 400, error: `Acao desconhecida: ${action}` };
}

/**
 * Sobe o servidor HTTP de sincronizacao LAN, pareamento QR/PIN e controle mobile PWA.
 * @param {object} [options] Configuracoes de controladores, role ('pc'|'mobile'), host, porta e dataRoot.
 * @returns {Promise<object>} Instancia do servidor com utilitarios de pareamento, bundle e encerramento.
 */
export async function createMobileSyncServer({
    getControllers,
    onBeforeHandoffOut = null,
    role = 'pc',
    host = '0.0.0.0',
    port = 17899,
    dataRoot = process.cwd(),
    deviceName = hostname(),
    log = () => {},
} = {}) {
    const resolvedDataRoot = resolve(dataRoot);
    const peerPath = join(resolvedDataRoot, PEER_FILENAME);

    const resolveMap = () => (typeof getControllers === 'function' ? getControllers() : (getControllers || new Map()));

    const activeTokens = new Map();
    const localLoopbackToken = generateBearerToken();
    activeTokens.set(localLoopbackToken, { createdAt: Date.now(), label: 'local-loopback' });

    const credentials = {
        pin: generatePin(),
        pairCode: generatePairCode(),
        pairCodeExpiresAt: Date.now() + PAIR_CODE_TTL_MS,
        setupCode: generateSetupCode(),
        setupCodeExpiresAt: Date.now() + SETUP_CODE_TTL_MS,
    };

    const rateLimits = new Map();

    const readSavedPeer = () => {
        try {
            if (!existsSync(peerPath)) return null;
            const parsed = JSON.parse(readFileSync(peerPath, 'utf8'));
            if (!parsed?.url || !parsed?.token) return null;
            return parsed;
        } catch {
            return null;
        }
    };

    const writeSavedPeer = (peer) => {
        mkdirSync(dirname(peerPath), { recursive: true });
        writeFileSync(peerPath, JSON.stringify(peer, null, 2), 'utf8');
    };

    const isAuthenticated = (req) => {
        const offered = extractRequestToken(req);
        if (!offered) return false;
        let matched = false;
        for (const validToken of activeTokens.keys()) {
            if (safeEqual(validToken, offered)) matched = true;
        }
        return matched;
    };

    const buildAccountsSummary = (accounts = DEFAULT_ACCOUNTS) => {
        const map = resolveMap();
        const summary = [];
        for (const acc of accounts) {
            const ctrl = resolveController(map, acc);
            if (!ctrl) continue;
            const snap = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false }) || null;
            const rawSess = ctrl.getRawSession?.() || null;
            summary.push({
                account: acc,
                status: snap?.status || 'disconnected',
                nick: snap?.trainer?.nick && snap.trainer.nick !== '-' ? snap.trainer.nick : (rawSess?.nick || null),
                level: Number(snap?.trainer?.level || 0),
                huntSlug: snap?.trainer?.huntSlug || null,
                huntName: snap?.trainer?.huntName || '-',
                gold: Number(snap?.trainer?.gold || 0),
                hasSession: Boolean(rawSess?.token && rawSess?.nick),
            });
        }
        return summary;
    };

    const pauseActiveAccounts = async (accounts = DEFAULT_ACCOUNTS) => {
        const map = resolveMap();
        const paused = [];
        for (const acc of accounts) {
            const ctrl = resolveController(map, acc);
            if (!ctrl) continue;
            const snap = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false }) || null;
            if (isRunningStatus(snap?.status)) {
                await ctrl.pause?.();
                paused.push(acc);
            }
        }
        return paused;
    };

    let boundPort = Number(port) || 0;

    const getPairingInfo = () => {
        const now = Date.now();
        if (now > credentials.pairCodeExpiresAt) {
            credentials.pairCode = generatePairCode();
            credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
        }
        if (now > credentials.setupCodeExpiresAt) {
            credentials.setupCode = generateSetupCode();
            credentials.setupCodeExpiresAt = now + SETUP_CODE_TTL_MS;
        }
        const lanIps = listLanIpv4Addresses();
        const primaryIp = lanIps[0] || '127.0.0.1';
        const localUrl = `http://127.0.0.1:${boundPort}`;
        const lanUrls = lanIps.map((ip) => `http://${ip}:${boundPort}`);
        const lanUrl = `http://${primaryIp}:${boundPort}`;
        const pairUrl = `${lanUrl}/?pair=${credentials.pairCode}`;
        const setupUrl = `${lanUrl}/celular?code=${credentials.setupCode}`;
        const setupCommand = `curl -s ${lanUrl}/s/${credentials.setupCode} | bash`;
        const qrSvg = renderQrSvg(setupUrl, { size: 220, margin: 2 });
        return {
            role,
            deviceName,
            port: boundPort,
            pin: credentials.pin,
            pairCode: credentials.pairCode,
            pairCodeExpiresAt: credentials.pairCodeExpiresAt,
            setupCode: credentials.setupCode,
            setupCodeExpiresAt: credentials.setupCodeExpiresAt,
            localUrl,
            lanUrl,
            lanUrls,
            pairUrl,
            setupUrl,
            setupCommand,
            qrSvg,
        };
    };

    const regenerateCredentials = () => {
        const now = Date.now();
        credentials.pin = generatePin();
        credentials.pairCode = generatePairCode();
        credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
        credentials.setupCode = generateSetupCode();
        credentials.setupCodeExpiresAt = now + SETUP_CODE_TTL_MS;
        return getPairingInfo();
    };

    const server = createServer(async (req, res) => {
        const reqUrl = new URL(req.url || '/', 'http://localhost');
        const urlPath = reqUrl.pathname;

        if (req.method === 'OPTIONS') {
            res.writeHead(204, {
                'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Nexo-Token',
            });
            res.end();
            return;
        }

        if (req.method === 'GET' && urlPath === '/') {
            const html = existsSync(MOBILE_HUB_HTML_PATH)
                ? readFileSync(MOBILE_HUB_HTML_PATH, 'utf8')
                : FALLBACK_MOBILE_HTML;
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
            });
            res.end(html);
            return;
        }

        if (req.method === 'GET' && (urlPath === '/celular' || urlPath === '/setup' || urlPath.startsWith('/setup/'))) {
            const info = getPairingInfo();
            const offeredCode = String(
                reqUrl.searchParams.get('code') || (urlPath.startsWith('/setup/') ? decodeURIComponent(urlPath.slice('/setup/'.length)) : ''),
            ).trim();
            const now = Date.now();
            const valid = Boolean(offeredCode)
                && now <= credentials.setupCodeExpiresAt
                && safeEqual(credentials.setupCode, offeredCode);
            const html = buildMobileLandingHtml({
                valid,
                origin: resolveRequestOrigin(req, info.lanUrl),
                setupCode: credentials.setupCode,
                pairCode: info.pairCode,
                deviceName,
            });
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
            });
            res.end(html);
            return;
        }

        if (req.method === 'GET' && urlPath.startsWith('/s/')) {
            const clientIp = String(req.socket?.remoteAddress || 'unknown');
            const now = Date.now();
            const entry = rateLimits.get(clientIp) || { failures: [], lockedUntil: 0 };

            if (now < entry.lockedUntil) {
                res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end('echo "Muitas tentativas invalidas. Aguarde 60 segundos." >&2\nexit 1\n');
                return;
            }

            let offeredCode = '';
            try {
                offeredCode = decodeURIComponent(urlPath.slice('/s/'.length)).trim();
            } catch {
                offeredCode = '';
            }

            const codeValid = Boolean(offeredCode)
                && now <= credentials.setupCodeExpiresAt
                && safeEqual(credentials.setupCode, offeredCode);

            if (!codeValid) {
                entry.failures = entry.failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
                entry.failures.push(now);
                if (entry.failures.length >= RATE_LIMIT_MAX_ATTEMPTS) {
                    entry.lockedUntil = now + RATE_LIMIT_LOCK_MS;
                }
                rateLimits.set(clientIp, entry);
                res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end('echo "Codigo de instalacao invalido ou expirado. Gere um novo QR Code no PC." >&2\nexit 1\n');
                return;
            }

            rateLimits.delete(clientIp);
            const info = getPairingInfo();
            const token = generateBearerToken();
            activeTokens.set(token, {
                createdAt: now,
                label: 'termux-lan-installer',
            });
            const script = buildTermuxLanInstallScript({
                origin: resolveRequestOrigin(req, info.lanUrl),
                token,
                deviceName,
            });
            res.writeHead(200, {
                'Content-Type': 'text/x-shellscript; charset=utf-8',
                'Cache-Control': 'no-store',
            });
            res.end(script);
            return;
        }

        if (req.method === 'GET' && urlPath === '/manifest.webmanifest') {
            res.writeHead(200, {
                'Content-Type': 'application/manifest+json; charset=utf-8',
                'Cache-Control': 'no-cache',
            });
            res.end(MANIFEST_JSON);
            return;
        }

        if (req.method === 'GET' && urlPath === '/sw.js') {
            res.writeHead(200, {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'no-cache',
            });
            res.end(SERVICE_WORKER_JS);
            return;
        }

        if (req.method === 'GET' && urlPath === '/icon.png') {
            if (!existsSync(ICON_PNG_PATH)) {
                sendJson(res, 404, { ok: false, error: 'Icone nao encontrado.' });
                return;
            }
            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Cache-Control': 'public, max-age=3600',
            });
            res.end(readFileSync(ICON_PNG_PATH));
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/info') {
            sendJson(res, 200, {
                ok: true,
                role,
                version: APP_VERSION,
                authRequired: true,
                deviceName,
                localLoopbackAllowed: true,
            });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/local-token') {
            if (!isLoopbackLocalRequest(req)) {
                sendJson(res, 403, { ok: false, error: 'Token automatico permitido apenas via loopback local (127.0.0.1/localhost).' });
                return;
            }
            sendJson(res, 200, {
                ok: true,
                token: localLoopbackToken,
                role,
                deviceName,
            });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/pair') {
            const clientIp = String(req.socket?.remoteAddress || 'unknown');
            const now = Date.now();
            const entry = rateLimits.get(clientIp) || { failures: [], lockedUntil: 0 };

            if (now < entry.lockedUntil) {
                sendJson(res, 429, {
                    ok: false,
                    locked: true,
                    retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
                    error: 'Muitas tentativas invalidas. Aguarde 60 segundos.',
                });
                return;
            }

            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }

            const offeredPin = typeof body.pin === 'string' || typeof body.pin === 'number'
                ? String(body.pin).trim()
                : '';
            const offeredCode = typeof body.pairCode === 'string' ? body.pairCode.trim() : '';

            const pinMatched = offeredPin ? safeEqual(credentials.pin, offeredPin) : false;
            const codeValid = Boolean(offeredCode) && now <= credentials.pairCodeExpiresAt && safeEqual(credentials.pairCode, offeredCode);

            if (!pinMatched && !codeValid) {
                entry.failures = entry.failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
                entry.failures.push(now);
                if (entry.failures.length >= RATE_LIMIT_MAX_ATTEMPTS) {
                    entry.lockedUntil = now + RATE_LIMIT_LOCK_MS;
                }
                rateLimits.set(clientIp, entry);
                sendJson(res, 401, {
                    ok: false,
                    error: offeredCode && now > credentials.pairCodeExpiresAt
                        ? 'Codigo QR expirado. Gere um novo QR Code.'
                        : 'PIN ou codigo QR invalido.',
                });
                return;
            }

            rateLimits.delete(clientIp);
            if (codeValid) {
                credentials.pairCode = generatePairCode();
                credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
            }
            const token = generateBearerToken();
            activeTokens.set(token, {
                createdAt: now,
                label: typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 64) : 'paired-device',
            });
            sendJson(res, 200, {
                ok: true,
                token,
                role,
                deviceName,
            });
            return;
        }

        if (urlPath.startsWith('/api/') && !isAuthenticated(req)) {
            sendJson(res, 401, { ok: false, error: 'Nao autorizado: informe o PIN ou escaneie o QR Code.' });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/pairing') {
            sendJson(res, 200, { ok: true, ...getPairingInfo() });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/setup/bundle.tar.gz') {
            const bundle = buildHeadlessTarGz(REPO_ROOT);
            res.writeHead(200, {
                'Content-Type': 'application/gzip',
                'Content-Disposition': 'attachment; filename="nexo-pokebot-android.tar.gz"',
                'Content-Length': String(bundle.length),
                'Cache-Control': 'no-store',
            });
            res.end(bundle);
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/snapshots') {
            const map = resolveMap();
            const accounts = {};
            for (const acc of DEFAULT_ACCOUNTS) {
                const ctrl = resolveController(map, acc);
                if (!ctrl) continue;
                accounts[acc] = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: true }) || null;
            }
            const savedPeer = readSavedPeer();
            sendJson(res, 200, {
                ok: true,
                role,
                deviceName,
                accounts,
                accountsSummary: buildAccountsSummary(),
                peer: savedPeer
                    ? {
                        configured: true,
                        url: savedPeer.url,
                        deviceName: savedPeer.deviceName || null,
                        role: savedPeer.role || 'pc',
                        pairedAt: savedPeer.pairedAt || null,
                    }
                    : { configured: false },
            });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/hunts') {
            const accParam = Number(reqUrl.searchParams.get('account') || 1);
            const ctrl = resolveController(resolveMap(), accParam);
            if (!ctrl) {
                sendJson(res, 404, { ok: false, error: `Conta ${accParam} nao encontrada.` });
                return;
            }
            const snap = ctrl.getSnapshot?.({ includeHunts: true, advisorLists: false }) || null;
            const hunts = Array.isArray(snap?.hunts)
                ? snap.hunts
                : (typeof ctrl.getHunts === 'function' ? ctrl.getHunts() : []);
            sendJson(res, 200, { ok: true, account: accParam, hunts: hunts || [] });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/action') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const acc = Number(body.account ?? 1);
            const ctrl = resolveController(resolveMap(), acc);
            if (!ctrl) {
                sendJson(res, 404, { ok: false, error: `Conta ${acc} nao encontrada.` });
                return;
            }
            const action = String(body.action || '').trim();
            if (!action) {
                sendJson(res, 400, { ok: false, error: 'Informe o campo action.' });
                return;
            }
            const result = await executeControllerAction(ctrl, action, body);
            const snapshot = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: true }) || null;
            if (!result.ok && result.statusCode) {
                sendJson(res, result.statusCode, { ok: false, error: result.error, snapshot });
                return;
            }
            sendJson(res, 200, { ok: result.ok, ...(result.error ? { error: result.error } : {}), snapshot });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/sync/ping') {
            sendJson(res, 200, {
                ok: true,
                role,
                deviceName,
                accountsSummary: buildAccountsSummary(),
            });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/sync/handoff-out') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const accounts = Array.isArray(body.accounts) && body.accounts.length ? body.accounts.map(Number) : DEFAULT_ACCOUNTS;
            const pauseSource = body.pauseSource !== false;
            let pausedAccounts = [];
            if (pauseSource) {
                await onBeforeHandoffOut?.(accounts);
                pausedAccounts = await pauseActiveAccounts(accounts);
            }
            const bundle = exportSyncBundle(resolveMap(), { source: role, accounts });
            sendJson(res, 200, { ok: true, pausedAccounts, bundle });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/sync/handoff-in') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const accounts = Array.isArray(body.accounts) && body.accounts.length ? body.accounts.map(Number) : DEFAULT_ACCOUNTS;
            const autoStart = body.autoStart !== false;
            const overwriteConfig = body.overwriteConfig !== false;
            const result = importSyncBundle(resolveMap(), body.bundle, {
                accounts,
                overwriteConfig,
                autoStart,
                log,
            });
            if (!result.ok) {
                sendJson(res, 400, result);
                return;
            }
            sendJson(res, 200, result);
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/peer/connect') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            let normalizedUrl;
            try {
                normalizedUrl = normalizePeerUrl(body.url);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err.message });
                return;
            }

            try {
                const pairResp = await fetch(`${normalizedUrl}/api/pair`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        pin: body.pin,
                        pairCode: body.pairCode,
                        label: deviceName,
                    }),
                    signal: AbortSignal.timeout(5000),
                });
                const pairData = await pairResp.json().catch(() => ({}));
                if (!pairResp.ok || !pairData?.token) {
                    sendJson(res, pairResp.status >= 400 ? pairResp.status : 400, {
                        ok: false,
                        error: pairData?.error || 'Falha no pareamento com o outro dispositivo.',
                    });
                    return;
                }

                const pingResp = await fetch(`${normalizedUrl}/api/sync/ping`, {
                    headers: { Authorization: `Bearer ${pairData.token}` },
                    signal: AbortSignal.timeout(5000),
                });
                const pingData = await pingResp.json().catch(() => ({}));
                if (!pingResp.ok) {
                    sendJson(res, 502, {
                        ok: false,
                        error: pingData?.error || 'Pareado, mas o ping de verificacao falhou.',
                    });
                    return;
                }

                const peer = {
                    url: normalizedUrl,
                    token: pairData.token,
                    deviceName: pingData.deviceName || pairData.deviceName || 'Peer',
                    role: pingData.role || pairData.role || 'pc',
                    pairedAt: Date.now(),
                };
                writeSavedPeer(peer);
                sendJson(res, 200, {
                    ok: true,
                    peer: {
                        url: peer.url,
                        deviceName: peer.deviceName,
                        role: peer.role,
                        pairedAt: peer.pairedAt,
                    },
                    accountsSummary: pingData.accountsSummary || [],
                });
            } catch (err) {
                sendJson(res, 502, {
                    ok: false,
                    error: `Nao foi possivel alcancar ${normalizedUrl}: ${err?.message || err}`,
                });
            }
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/peer/status') {
            const peer = readSavedPeer();
            if (!peer) {
                sendJson(res, 200, { configured: false, online: false });
                return;
            }
            try {
                const pingResp = await fetch(`${peer.url}/api/sync/ping`, {
                    headers: { Authorization: `Bearer ${peer.token}` },
                    signal: AbortSignal.timeout(2500),
                });
                const pingData = await pingResp.json().catch(() => ({}));
                if (!pingResp.ok) {
                    sendJson(res, 200, {
                        configured: true,
                        online: false,
                        url: peer.url,
                        deviceName: peer.deviceName || null,
                        role: peer.role || 'pc',
                        pairedAt: peer.pairedAt || null,
                        error: pingData?.error || `HTTP ${pingResp.status}`,
                    });
                    return;
                }
                sendJson(res, 200, {
                    configured: true,
                    online: true,
                    url: peer.url,
                    deviceName: pingData.deviceName || peer.deviceName || null,
                    role: pingData.role || peer.role || 'pc',
                    pairedAt: peer.pairedAt || null,
                    pcAccounts: pingData.accountsSummary || [],
                });
            } catch (err) {
                sendJson(res, 200, {
                    configured: true,
                    online: false,
                    url: peer.url,
                    deviceName: peer.deviceName || null,
                    role: peer.role || 'pc',
                    pairedAt: peer.pairedAt || null,
                    error: err?.message || 'Offline',
                });
            }
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/peer/pull-from-pc') {
            const peer = readSavedPeer();
            if (!peer) {
                sendJson(res, 400, { ok: false, error: 'Nenhum PC pareado ainda.' });
                return;
            }
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const handoff = body.handoff !== false;
            const accounts = Array.isArray(body.accounts) && body.accounts.length ? body.accounts.map(Number) : DEFAULT_ACCOUNTS;

            try {
                const outResp = await fetch(`${peer.url}/api/sync/handoff-out`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${peer.token}`,
                    },
                    body: JSON.stringify({ pauseSource: handoff, accounts }),
                    signal: AbortSignal.timeout(10000),
                });
                const outData = await outResp.json().catch(() => ({}));
                if (!outResp.ok || !outData?.bundle) {
                    sendJson(res, 502, {
                        ok: false,
                        error: outData?.error || 'Falha ao puxar sessoes do dispositivo pareado.',
                    });
                    return;
                }

                const importResult = importSyncBundle(resolveMap(), outData.bundle, {
                    accounts,
                    overwriteConfig: true,
                    autoStart: handoff,
                    log,
                });
                sendJson(res, 200, {
                    ok: importResult.ok,
                    handoff,
                    pausedRemote: outData.pausedAccounts || [],
                    imported: importResult.imported,
                    skipped: importResult.skipped,
                    started: importResult.started,
                    errors: importResult.errors,
                });
            } catch (err) {
                sendJson(res, 502, {
                    ok: false,
                    error: `Erro de rede ao puxar do PC: ${err?.message || err}`,
                });
            }
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/peer/push-to-pc') {
            const peer = readSavedPeer();
            if (!peer) {
                sendJson(res, 400, { ok: false, error: 'Nenhum PC pareado ainda.' });
                return;
            }
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const handoff = body.handoff !== false;
            const accounts = Array.isArray(body.accounts) && body.accounts.length ? body.accounts.map(Number) : DEFAULT_ACCOUNTS;

            const pausedLocal = handoff ? await pauseActiveAccounts(accounts) : [];
            const bundle = exportSyncBundle(resolveMap(), { source: role, accounts });

            try {
                const inResp = await fetch(`${peer.url}/api/sync/handoff-in`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${peer.token}`,
                    },
                    body: JSON.stringify({
                        bundle,
                        accounts,
                        autoStart: handoff,
                        overwriteConfig: true,
                    }),
                    signal: AbortSignal.timeout(10000),
                });
                const inData = await inResp.json().catch(() => ({}));
                if (!inResp.ok || inData?.ok === false) {
                    sendJson(res, 502, {
                        ok: false,
                        error: inData?.error || 'Falha ao enviar sessoes para o dispositivo pareado.',
                    });
                    return;
                }
                sendJson(res, 200, {
                    ok: true,
                    handoff,
                    pausedLocal,
                    remote: inData,
                });
            } catch (err) {
                sendJson(res, 502, {
                    ok: false,
                    error: `Erro de rede ao enviar para o PC: ${err?.message || err}`,
                });
            }
            return;
        }

        sendJson(res, 404, { ok: false, error: 'Rota nao encontrada.' });
    });

    await new Promise((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(port, host, () => {
            server.removeListener('error', rejectListen);
            resolveListen();
        });
    });

    const address = server.address();
    boundPort = typeof address === 'object' && address ? address.port : Number(port) || 0;

    let closed = false;
    const close = async () => {
        if (closed) return;
        closed = true;
        await new Promise((resolveClose) => {
            const timer = setTimeout(resolveClose, 300);
            server.close(() => {
                clearTimeout(timer);
                resolveClose();
            });
            server.closeAllConnections?.();
        });
    };

    return {
        server,
        port: boundPort,
        host,
        role,
        url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${boundPort}`,
        getPairingInfo,
        regenerateCredentials,
        exportBundle: (opts) => exportSyncBundle(resolveMap(), { source: role, ...(opts || {}) }),
        importBundle: (bundle, opts) => importSyncBundle(resolveMap(), bundle, { log, ...(opts || {}) }),
        close,
    };
}
