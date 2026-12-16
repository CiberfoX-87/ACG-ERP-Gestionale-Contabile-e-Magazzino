#!/usr/bin/env sh
# Impacchettatore release multipiattaforma per ACG ERP (Server Web/Node.js + Client PDL Nativo Rust + Server Rust)
set -eu

VERSION="${1:-2.0.0}"
OUT_DIR="release-artifacts/v${VERSION}"
rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

echo "==> [1/5] Compilazione Web UI e bundle produzione Server Node.js..."
npm run lint
npm run build
npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist-server/server.mjs

WEB_STAGE="${OUT_DIR}/acg-erp-server-v${VERSION}-node-bundle"
mkdir -p "${WEB_STAGE}/config" "${WEB_STAGE}/data"
cp -R dist "${WEB_STAGE}/dist"
cp -R dist-server "${WEB_STAGE}/dist-server"
cp package.json Dockerfile docker-compose.yml .dockerignore LICENSE CODE_OF_CONDUCT.md SECURITY.md CONTRIBUTING.md README.md CHANGELOG.md .env.example "${WEB_STAGE}/"
if [ -f "package-lock.json" ]; then
  cp package-lock.json "${WEB_STAGE}/"
fi
cp config/admin.config.example.json "${WEB_STAGE}/config/"

tar -C "${OUT_DIR}" -czf "${OUT_DIR}/acg-erp-server-v${VERSION}-web-node.tar.gz" "acg-erp-server-v${VERSION}-node-bundle"
rm -rf "${WEB_STAGE}"

echo "==> [2/5] Impacchettamento sorgenti compilabili Client PDL e Server Rust (Linux / Windows / macOS)..."
SRC_STAGE="${OUT_DIR}/acg-erp-native-sources-v${VERSION}"
mkdir -p "${SRC_STAGE}"
cp Makefile configure LICENSE CODE_OF_CONDUCT.md SECURITY.md CONTRIBUTING.md README.md CHANGELOG.md "${SRC_STAGE}/"
# Copia client/ e rust-server/ escludendo directory di build temporanee target/
tar --exclude='target' --exclude='*.log' -cf - client rust-server | tar -xf - -C "${SRC_STAGE}"
tar -C "${OUT_DIR}" -czf "${OUT_DIR}/acg-erp-native-sources-v${VERSION}.tar.gz" "acg-erp-native-sources-v${VERSION}"
rm -rf "${SRC_STAGE}"

echo "==> [3/5] Compilazione binari nativi Rust (se toolchain Cargo presente su questo host)..."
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
  echo "    Nota: toolchain Cargo non presente su questo host; incluso pacchetto sorgenti nativi multi-piattaforma."
fi

echo "==> [4/5] Estrazione note di rilascio da CHANGELOG.md..."
node -e '
const fs = require("fs");
const ver = process.argv[1];
const out = process.argv[2];
const md = fs.readFileSync("CHANGELOG.md", "utf8");
const esc = ver.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const re = new RegExp(`## \\[${esc}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`);
const m = md.match(re);
const header = `# ACG ERP v${ver} — Note di Rilascio\n\n`;
const body = m ? m[0].trim() : `Rilascio v${ver} — consultare CHANGELOG.md.`;
fs.writeFileSync(out, header + body + "\n", "utf8");
' "${VERSION}" "${OUT_DIR}/RELEASE_NOTES.md"

echo "==> [5/5] Generazione checksum SHA256 e SHA512 e riepilogo artefatti..."
(
  cd "${OUT_DIR}"
  FILES_TO_HASH=$(ls -1 *.tar.gz *.zip RELEASE_NOTES.md 2>/dev/null || true)
  if [ -n "${FILES_TO_HASH}" ]; then
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum ${FILES_TO_HASH} > SHA256SUMS.txt
      sha512sum ${FILES_TO_HASH} > SHA512SUMS.txt
    elif command -v shasum >/dev/null 2>&1; then
      shasum -a 256 ${FILES_TO_HASH} > SHA256SUMS.txt
      shasum -a 512 ${FILES_TO_HASH} > SHA512SUMS.txt
    fi
  fi
)

echo "==> Artefatti di release pronti in ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
