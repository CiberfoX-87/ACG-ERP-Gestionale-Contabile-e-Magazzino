#!/usr/bin/env sh
# Script di compilazione client nativo ACG ERP PDL (acg-pdl) per Apple macOS / Xcode
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CLIENT_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"

# Permette sia l'esecuzione da Xcode ($CONFIGURATION / $ACTION) sia da shell CLI
PROFILE="release"
UNIVERSAL="0"

for arg in "$@"; do
  case "$arg" in
    --debug) PROFILE="debug" ;;
    --release) PROFILE="release" ;;
    --universal) UNIVERSAL="1" ;;
    --help|-h)
      cat <<'EOF'
Uso: ./build-macos.sh [--release|--debug] [--universal]
Supporta l'invocazione diretta da Xcode (variabili ACTION, CONFIGURATION, BUILT_PRODUCTS_DIR).
EOF
      exit 0
      ;;
  esac
done

if [ "${CONFIGURATION:-}" = "Debug" ]; then
  PROFILE="debug"
elif [ "${CONFIGURATION:-}" = "Release" ]; then
  PROFILE="release"
fi

# Aggiunge ~/.cargo/bin al PATH quando invocato da Xcode GUI
if [ -n "${HOME:-}" ] && [ -d "${HOME}/.cargo/bin" ]; then
  PATH="${HOME}/.cargo/bin:${PATH}"
  export PATH
fi

OUT_DIR="${BUILT_PRODUCTS_DIR:-${SCRIPT_DIR}/build/${PROFILE}}"

if [ "${ACTION:-build}" = "clean" ]; then
  if command -v cargo >/dev/null 2>&1; then
    cd "${CLIENT_DIR}" && cargo clean
  fi
  rm -rf "${SCRIPT_DIR}/build"
  echo "Pulizia Xcode/macOS completata."
  exit 0
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "Errore: 'cargo' non trovato nel PATH (incluso ~/.cargo/bin)." >&2
  echo "Installare Rust tramite https://rustup.rs/ e i Xcode Command Line Tools." >&2
  exit 1
fi

CARGO_FLAGS=""
if [ "${PROFILE}" = "release" ]; then
  CARGO_FLAGS="--release"
fi

mkdir -p "${OUT_DIR}"
cd "${CLIENT_DIR}"

HAS_ARM64="0"
HAS_X86_64="0"
if command -v rustup >/dev/null 2>&1; then
  INSTALLED_TARGETS="$(rustup target list --installed 2>/dev/null || true)"
  case "${INSTALLED_TARGETS}" in *aarch64-apple-darwin*) HAS_ARM64="1" ;; esac
  case "${INSTALLED_TARGETS}" in *x86_64-apple-darwin*) HAS_X86_64="1" ;; esac
fi

if [ "${UNIVERSAL}" = "1" ] || { [ "${HAS_ARM64}" = "1" ] && [ "${HAS_X86_64}" = "1" ] && command -v lipo >/dev/null 2>&1; }; then
  echo "==> Compilazione macOS Universal Binary (arm64 + x86_64, ${PROFILE})..."
  cargo build ${CARGO_FLAGS} --target aarch64-apple-darwin
  cargo build ${CARGO_FLAGS} --target x86_64-apple-darwin
  lipo -create \
    "${CLIENT_DIR}/target/aarch64-apple-darwin/${PROFILE}/acg-pdl" \
    "${CLIENT_DIR}/target/x86_64-apple-darwin/${PROFILE}/acg-pdl" \
    -output "${OUT_DIR}/acg-pdl"
else
  echo "==> Compilazione macOS nativa (${PROFILE})..."
  cargo build ${CARGO_FLAGS}
  cp -f "${CLIENT_DIR}/target/${PROFILE}/acg-pdl" "${OUT_DIR}/acg-pdl"
fi

chmod 0755 "${OUT_DIR}/acg-pdl"
cp -f "${CLIENT_DIR}/pdl-config.toml.example" "${OUT_DIR}/pdl-config.toml.example"
echo "==> Binario macOS pronto: ${OUT_DIR}/acg-pdl"
