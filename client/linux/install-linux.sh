#!/usr/bin/env sh
# Script di installazione client PDL (acg-pdl) su Linux
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CLIENT_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"
PREFIX="/usr/local"
PROFILE="release"
DESTDIR=""

usage() {
  cat <<'EOF'
Uso: ./install-linux.sh [OPZIONI]

Opzioni:
  --prefix=DIR       Directory di destinazione binari (predefinita: /usr/local)
  --destdir=DIR      Staging root per packaging (predefinito: vuoto)
  --debug            Installa la build debug invece della release
  -h, --help         Mostra questo aiuto
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --prefix=*) PREFIX="${1#*=}" ;;
    --destdir=*) DESTDIR="${1#*=}" ;;
    --debug) PROFILE="debug" ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opzione non supportata: $1" >&2; exit 1 ;;
  esac
  shift
done

BIN_SRC="${CLIENT_DIR}/target/${PROFILE}/acg-pdl"
if [ ! -f "${BIN_SRC}" ]; then
  echo "Binario non trovato in ${BIN_SRC}. Avvio compilazione..."
  sh "${SCRIPT_DIR}/build-linux.sh" "--${PROFILE}" "--prefix=${PREFIX}"
fi

cd "${CLIENT_DIR}"
make install PREFIX="${PREFIX}" DESTDIR="${DESTDIR}"

if [ -z "${DESTDIR}" ] && [ -n "${HOME:-}" ]; then
  CFG_DIR="${HOME}/.config/acg-pdl"
  CFG_FILE="${CFG_DIR}/config.toml"
  APP_DIR="${HOME}/.local/share/applications"

  install -d -m 0700 "${CFG_DIR}"
  if [ ! -f "${CFG_FILE}" ]; then
    install -m 0600 "${CLIENT_DIR}/pdl-config.toml.example" "${CFG_FILE}"
    echo "Creato profilo iniziale in ${CFG_FILE} (permessi 0600). Aggiornare socket_addr e auth_token."
  fi

  install -d -m 0755 "${APP_DIR}"
  install -m 0644 "${SCRIPT_DIR}/acg-pdl.desktop" "${APP_DIR}/acg-pdl.desktop"
  echo "Voce menu desktop installata in ${APP_DIR}/acg-pdl.desktop"
fi
