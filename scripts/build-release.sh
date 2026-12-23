#!/usr/bin/env sh
# Impacchettatore release multipiattaforma per ACG ERP — Architettura Monolitica Fortran 2018 su Socket IPC
set -eu

VERSION="${1:-3.1.0}"
OUT_DIR="release-artifacts/v${VERSION}"
rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

echo "==> [1/4] Impacchettamento sorgenti nativi completi (Server + Client PDL Fortran 2018)..."
SRC_STAGE="${OUT_DIR}/acg-erp-native-sources-v${VERSION}"
mkdir -p "${SRC_STAGE}"
cp Makefile configure releaser.sh Dockerfile.fortran LICENSE CODE_OF_CONDUCT.md SECURITY.md CONTRIBUTING.md README.md CHANGELOG.md RELEASE.md "${SRC_STAGE}/"
tar --exclude='build' --exclude='bin' --exclude='*.log' --exclude='*.o' --exclude='*.mod' -cf - fortran client | tar -xf - -C "${SRC_STAGE}"
tar -C "${OUT_DIR}" -czf "${OUT_DIR}/acg-erp-native-sources-v${VERSION}.tar.gz" "acg-erp-native-sources-v${VERSION}"
rm -rf "${SRC_STAGE}"

echo "==> [2/4] Verifica shim C11, compilazione binari monolitici Fortran e bundle Web/Node zero-dipendenze..."
make -C fortran test-shim
if command -v gfortran >/dev/null 2>&1; then
  make -C fortran server client test
  OS_NAME="$(uname -s | tr '[:upper:]' '[:lower:]')"
  ARCH_NAME="$(uname -m)"
  BIN_STAGE="${OUT_DIR}/acg-erp-fortran-v${VERSION}-${OS_NAME}-${ARCH_NAME}"
  mkdir -p "${BIN_STAGE}"
  cp fortran/bin/acg-server fortran/bin/acg-pdl "${BIN_STAGE}/"
  cp fortran/server/acg-server.conf.example fortran/client/pdl-config.conf.example README.md CHANGELOG.md LICENSE "${BIN_STAGE}/"
  tar -C "${OUT_DIR}" -czf "${OUT_DIR}/acg-erp-fortran-v${VERSION}-${OS_NAME}-${ARCH_NAME}.tar.gz" "acg-erp-fortran-v${VERSION}-${OS_NAME}-${ARCH_NAME}"
  rm -rf "${BIN_STAGE}"
else
  echo "    Nota: compilatore 'gfortran' non presente su questo host; verificato shim C11 e incluso pacchetto sorgenti Fortran."
fi

if [ -d "dist" ] && [ -f "dist-server/server.mjs" ]; then
  WEB_STAGE="${OUT_DIR}/acg-erp-web-zero-deps-v${VERSION}"
  mkdir -p "${WEB_STAGE}/dist" "${WEB_STAGE}/dist-server"
  cp -r dist/. "${WEB_STAGE}/dist/"
  cp dist-server/server.mjs "${WEB_STAGE}/dist-server/"
  cp package.json .env.example README.md CHANGELOG.md SECURITY.md LICENSE "${WEB_STAGE}/"
  tar -C "${OUT_DIR}" -czf "${OUT_DIR}/acg-erp-web-zero-deps-v${VERSION}.tar.gz" "acg-erp-web-zero-deps-v${VERSION}"
  rm -rf "${WEB_STAGE}"
fi

echo "==> [3/4] Estrazione note di rilascio da CHANGELOG.md..."
if command -v node >/dev/null 2>&1; then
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
else
  awk -v ver="${VERSION}" '
    $0 ~ "^## \\[" ver "\\]" { found=1; print; next }
    found && /^## \[/ { exit }
    found { print }
  ' CHANGELOG.md > "${OUT_DIR}/RELEASE_NOTES.md"
fi

echo "==> [4/4] Generazione checksum SHA256 e SHA512 e riepilogo artefatti..."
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
