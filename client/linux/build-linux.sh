#!/usr/bin/env sh
# Script di compilazione client nativo Fortran PDL (acg-pdl) per Linux da shell
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/../.." && pwd)"
PROFILE="release"
PREFIX="/usr/local"

usage() {
  cat <<'EOF'
Uso: ./build-linux.sh [OPZIONI]

Opzioni:
  --release          Compilazione ottimizzata release Fortran 2018 (predefinita)
  --debug            Compilazione debug con verifiche runtime (-fcheck=all)
  --prefix=DIR       Prefisso installazione per ./configure (predefinito: /usr/local)
  -h, --help         Mostra questo aiuto
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --release) PROFILE="release" ;;
    --debug) PROFILE="debug" ;;
    --prefix=*) PREFIX="${1#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opzione non supportata: $1" >&2; usage >&2; exit 1 ;;
  esac
  shift
done

if ! command -v gfortran >/dev/null 2>&1; then
  echo "Errore: 'gfortran' non trovato. Installare con: sudo apt install gfortran gcc make" >&2
  exit 1
fi

ARCH="$(uname -m 2>/dev/null || echo unknown)"
echo "==> Ambiente Linux (${ARCH}) | Compilazione Client PDL Fortran | Profilo: ${PROFILE}"

cd "${ROOT_DIR}"
sh ./configure "--prefix=${PREFIX}" "--${PROFILE}"
make client

OUT_BIN="${ROOT_DIR}/fortran/bin/acg-pdl"
echo "==> Compilazione Linux completata: ${OUT_BIN}"
