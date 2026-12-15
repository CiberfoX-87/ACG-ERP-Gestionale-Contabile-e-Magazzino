#!/usr/bin/env sh
# Script di compilazione client nativo PDL (acg-pdl) per Linux da shell
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CLIENT_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"
PROFILE="release"
TARGET=""
PREFIX="/usr/local"

usage() {
  cat <<'EOF'
Uso: ./build-linux.sh [OPZIONI]

Opzioni:
  --release          Compilazione ottimizzata release (predefinita)
  --debug            Compilazione debug con simboli
  --target=TRIPLE    Target Linux (es. x86_64-unknown-linux-gnu, aarch64-unknown-linux-gnu)
  --prefix=DIR       Prefisso installazione per ./configure (predefinito: /usr/local)
  -h, --help         Mostra questo aiuto
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --release) PROFILE="release" ;;
    --debug) PROFILE="debug" ;;
    --target=*) TARGET="${1#*=}" ;;
    --prefix=*) PREFIX="${1#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opzione non supportata: $1" >&2; usage >&2; exit 1 ;;
  esac
  shift
done

OS_NAME="$(uname -s 2>/dev/null || echo Unknown)"
if [ "$OS_NAME" != "Linux" ]; then
  echo "Avviso: questo script e' ottimizzato per Linux (rilevato: ${OS_NAME})." >&2
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "Errore: 'cargo' non trovato. Installare Rust con: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2
  exit 1
fi

ARCH="$(uname -m 2>/dev/null || echo unknown)"
echo "==> Ambiente Linux (${ARCH}) | Profilo: ${PROFILE}"

cd "${CLIENT_DIR}"
CONFIG_ARGS="--prefix=${PREFIX} --${PROFILE}"
if [ -n "$TARGET" ]; then
  CONFIG_ARGS="${CONFIG_ARGS} --target=${TARGET}"
fi

# shellcheck disable=SC2086
sh ./configure ${CONFIG_ARGS}
make build

if [ -n "$TARGET" ]; then
  OUT_BIN="${CLIENT_DIR}/target/${TARGET}/${PROFILE}/acg-pdl"
else
  OUT_BIN="${CLIENT_DIR}/target/${PROFILE}/acg-pdl"
fi

echo "==> Compilazione Linux completata: ${OUT_BIN}"
