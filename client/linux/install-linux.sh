#!/usr/bin/env sh
# Script di installazione client PDL Fortran (acg-pdl) e server su Linux
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/../.." && pwd)"
PREFIX="/usr/local"
PROFILE="release"
DESTDIR=""

for arg in "$@"; do
  case "$arg" in
    --prefix=*) PREFIX="${arg#*=}" ;;
    --destdir=*) DESTDIR="${arg#*=}" ;;
    --debug) PROFILE="debug" ;;
    -h|--help)
      echo "Uso: ./install-linux.sh [--prefix=DIR] [--destdir=DIR] [--debug]"
      exit 0
      ;;
  esac
done

BIN_SRC="${ROOT_DIR}/fortran/bin/acg-pdl"
if [ ! -f "${BIN_SRC}" ]; then
  sh "${SCRIPT_DIR}/build-linux.sh" "--${PROFILE}" "--prefix=${PREFIX}"
fi

cd "${ROOT_DIR}"
make install PREFIX="${PREFIX}" DESTDIR="${DESTDIR}"

if [ -z "${DESTDIR}" ] && [ -n "${HOME:-}" ]; then
  CFG_DIR="${HOME}/.config/acg-pdl"
  CFG_FILE="${CFG_DIR}/pdl-config.conf"
  APP_DIR="${HOME}/.local/share/applications"

  install -d -m 0700 "${CFG_DIR}"
  if [ ! -f "${CFG_FILE}" ]; then
    install -m 0600 "${ROOT_DIR}/fortran/client/pdl-config.conf.example" "${CFG_FILE}"
    echo "Creato profilo iniziale in ${CFG_FILE} (permessi 0600)."
  fi

  install -d -m 0755 "${APP_DIR}"
  install -m 0644 "${SCRIPT_DIR}/acg-pdl.desktop" "${APP_DIR}/acg-pdl.desktop"
  echo "Voce menu desktop installata in ${APP_DIR}/acg-pdl.desktop"
fi
