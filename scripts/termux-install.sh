#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/felipegakkeku/nexo-pokebot.git"
REPO_DIR="${NEXO_DIR:-$HOME/nexo-pokebot}"
BIN_DIR="${PREFIX:-$HOME/.local}/bin"

echo "[Nexo PokeBot] Preparando ambiente no Termux..."

if command -v pkg >/dev/null 2>&1; then
    pkg update -y
    pkg install -y nodejs-lts git
fi

if ! command -v node >/dev/null 2>&1; then
    echo "[Nexo PokeBot] Erro: Node.js nao encontrado. Instale nodejs-lts e tente novamente." >&2
    exit 1
fi

if ! command -v git >/dev/null 2>&1; then
    echo "[Nexo PokeBot] Erro: git nao encontrado. Instale git e tente novamente." >&2
    exit 1
fi

NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])")"
if [ "$NODE_MAJOR" -lt 22 ]; then
    echo "[Nexo PokeBot] Aviso: Node.js v$NODE_MAJOR detectado. Recomendado Node.js 22+ para WebSocket nativo."
fi

if [ -d "$REPO_DIR/.git" ]; then
    echo "[Nexo PokeBot] Atualizando repositorio em $REPO_DIR..."
    git -C "$REPO_DIR" pull --ff-only
else
    echo "[Nexo PokeBot] Clonando repositorio em $REPO_DIR..."
    git clone --depth 1 "$REPO_URL" "$REPO_DIR"
fi

chmod +x "$REPO_DIR/scripts/termux-install.sh" "$REPO_DIR/scripts/termux-start.sh"

mkdir -p "$BIN_DIR"
cat > "$BIN_DIR/nexo" <<EOF
#!/usr/bin/env bash
exec bash "$REPO_DIR/scripts/termux-start.sh" "\$@"
EOF
chmod +x "$BIN_DIR/nexo"

echo ""
echo "[Nexo PokeBot] Instalacao concluida!"
echo "1. Execute: nexo"
echo "2. Abra no Chrome do celular: http://127.0.0.1:17899"
echo "3. Dica: nas configuracoes do Android, deixe a bateria do Termux em 'Sem restricoes'."
