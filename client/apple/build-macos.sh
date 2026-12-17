#!/usr/bin/env sh
# Script di compilazione client nativo Fortran 2018 (acg-pdl) per Apple macOS / Xcode
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/../.." && pwd)"
PROFILE="release"

for arg in "$@"; do
  case "$arg" in
    --debug) PROFILE="debug" ;;
    --release) PROFILE="release" ;;
    --help|-h)
      echo "Uso: ./build-macos.sh [--release|--debug]"
      exit 0
      ;;
  esac
done

if [ "${CONFIGURATION:-}" = "Debug" ]; then
  PROFILE="debug"
elif [ "${CONFIGURATION:-}" = "Release" ]; then
  PROFILE="release"
fi

# Aggiunge Homebrew macOS (/opt/homebrew/bin e /usr/local/bin) al PATH per Xcode GUI
PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"
export PATH

OUT_DIR="${BUILT_PRODUCTS_DIR:-${SCRIPT_DIR}/build/${PROFILE}}"

if [ "${ACTION:-build}" = "clean" ]; then
  make -C "${ROOT_DIR}/fortran" clean
  rm -rf "${SCRIPT_DIR}/build"
  echo "Pulizia Xcode/macOS completata."
  exit 0
fi

if ! command -v gfortran >/dev/null 2>&1; then
  echo "Errore: 'gfortran' non trovato. Installare su macOS con: brew install gcc" >&2
  exit 1
fi

mkdir -p "${OUT_DIR}"
cd "${ROOT_DIR}"
sh ./configure "--${PROFILE}"
make -C fortran server client

cp -f "${ROOT_DIR}/fortran/bin/acg-pdl" "${OUT_DIR}/acg-pdl"
cp -f "${ROOT_DIR}/fortran/bin/acg-server" "${OUT_DIR}/acg-server"
chmod 0755 "${OUT_DIR}/acg-pdl" "${OUT_DIR}/acg-server"
cp -f "${ROOT_DIR}/fortran/client/pdl-config.conf.example" "${OUT_DIR}/pdl-config.conf.example"
echo "==> Binari macOS Fortran pronti in ${OUT_DIR}"
