#!/usr/bin/env sh
# Multi-platform release packager for ACG ERP (Web/Node.js Server + Native Rust PDL + Rust Server)
set -eu

VERSION="${1:-2.0.0}"
OUT_DIR="release-artifacts/v${VERSION}"
rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

echo "==> [1/4] Building Web UI & Production Node Server bundle..."
npm run lint
npm run build
npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist-server/server.mjs

WEB_STAGE="${OUT_DIR}/acg-erp-server-v${VERSION}-node-bundle"
mkdir -p "${WEB_STAGE}/config" "${WEB_STAGE}/data"
cp -R dist "${WEB_STAGE}/dist"
cp -R dist-server "${WEB_STAGE}/dist-server"
cp package.json package-lock.json Dockerfile docker-compose.yml .dockerignore LICENSE CODE_OF_CONDUCT.md SECURITY.md README.md CHANGELOG.md .env.example "${WEB_STAGE}/" 2>/dev/null || \
  cp package.json Dockerfile docker-compose.yml .dockerignore LICENSE CODE_OF_CONDUCT.md SECURITY.md README.md CHANGELOG.md .env.example "${WEB_STAGE}/"
cp config/admin.config.example.json "${WEB_STAGE}/config/"

tar -C "${OUT_DIR}" -czf "${OUT_DIR}/acg-erp-server-v${VERSION}-web-node.tar.gz" "acg-erp-server-v${VERSION}-node-bundle"
rm -rf "${WEB_STAGE}"

echo "==> [2/4] Building Native Rust PDL Client & Rust Server (if cargo is installed)..."
if command -v cargo >/dev/null 2>&1; then
  OS_NAME="$(uname -s | tr '[:upper:]' '[:lower:]')"
  ARCH_NAME="$(uname -m)"
  BIN_STAGE="${OUT_DIR}/acg-erp-native-v${VERSION}-${OS_NAME}-${ARCH_NAME}"
  mkdir -p "${BIN_STAGE}"

  (cd client && cargo build --release)
  if [ -f "client/target/release/acg-pdl" ]; then
    cp "client/target/release/acg-pdl" "${BIN_STAGE}/"
  fi
  cp client/pdl-config.toml.example README.md CHANGELOG.md LICENSE "${BIN_STAGE}/"

  if (cd rust-server && cargo build --release --bin acg-server); then
    if [ -f "rust-server/target/release/acg-server" ]; then
      cp "rust-server/target/release/acg-server" "${BIN_STAGE}/"
    fi
  fi

  tar -C "${OUT_DIR}" -czf "${OUT_DIR}/acg-erp-native-v${VERSION}-${OS_NAME}-${ARCH_NAME}.tar.gz" "acg-erp-native-v${VERSION}-${OS_NAME}-${ARCH_NAME}"
  rm -rf "${BIN_STAGE}"
else
  echo "    Nota: toolchain Cargo non presente su questo host; generato solo bundle Web/Node.js."
fi

echo "==> [3/4] Generating SHA256 & SHA512 checksums..."
(
  cd "${OUT_DIR}"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum *.tar.gz *.zip 2>/dev/null > SHA256SUMS.txt || true
    sha512sum *.tar.gz *.zip 2>/dev/null > SHA512SUMS.txt || true
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 *.tar.gz *.zip 2>/dev/null > SHA256SUMS.txt || true
    shasum -a 512 *.tar.gz *.zip 2>/dev/null > SHA512SUMS.txt || true
  fi
)

echo "==> [4/4] Release artifacts ready in ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
