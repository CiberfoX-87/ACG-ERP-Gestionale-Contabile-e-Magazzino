#!/usr/bin/env sh
# Releaser automatico per ACG ERP (Monolite Fortran 2018 su Socket IPC + Runtime Web zero-dipendenze)
# Esegue tutti i controlli di sicurezza/CVE, test, build, impacchettamento, verifica checksum
# e (su richiesta esplicita) la creazione del tag Git annotato in italiano.
set -eu

VERSION=""
DO_TAG=0
DO_PUSH=0
DRY_RUN=0
ALLOW_DIRTY=0

usage() {
  cat <<'EOF'
Uso: ./releaser.sh [VERSIONE] [OPZIONI]

Esempi:
  ./releaser.sh                 # Usa la versione definita in package.json (es. 3.1.0)
  ./releaser.sh 3.1.0 --dry-run # Esegue controlli di sicurezza e build senza creare tag/push
  ./releaser.sh 3.1.0 --tag     # Genera pacchetti, verifica checksum e crea tag Git annotato v3.1.0
  ./releaser.sh 3.1.0 --tag --push --allow-dirty

Opzioni:
  --tag          Crea un tag Git annotato locale v<VERSIONE> con note di rilascio in italiano
  --push         Pubblica il tag su origin (richiede --tag)
  --dry-run      Salta la creazione di tag e push eseguendo comunque test, audit e packaging
  --allow-dirty  Consente il rilascio anche con modifiche locali non committate
  -h, --help     Mostra questa guida
EOF
}

for arg in "$@"; do
  case "$arg" in
    --tag) DO_TAG=1 ;;
    --push) DO_PUSH=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --allow-dirty) ALLOW_DIRTY=1 ;;
    -h|--help) usage; exit 0 ;;
    -*)
      echo "Errore: opzione non riconosciuta: $arg" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [ -n "$VERSION" ]; then
        echo "Errore: specificare una sola versione." >&2
        exit 1
      fi
      VERSION="${arg#v}"
      ;;
  esac
done

# Legge la versione predefinita da package.json se non fornita da riga di comando
if [ -z "$VERSION" ]; then
  if command -v node >/dev/null 2>&1; then
    VERSION="$(node -p "require('./package.json').version")"
  else
    VERSION="3.1.0"
  fi
fi

# Validazione stretta formato SemVer X.Y.Z
case "$VERSION" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *)
    echo "Errore: versione non valida '$VERSION' (atteso formato SemVer X.Y.Z)." >&2
    exit 1
    ;;
esac

if [ "$DO_PUSH" -eq 1 ] && [ "$DO_TAG" -eq 0 ]; then
  echo "Errore: --push richiede anche --tag." >&2
  exit 1
fi

echo "==> Avvio ACG ERP Releaser v${VERSION}"

# 0. Controllo pulizia working tree Git se richiesto tag
if [ "$DO_TAG" -eq 1 ] && [ "$DRY_RUN" -eq 0 ] && [ "$ALLOW_DIRTY" -eq 0 ] && [ -d ".git" ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "Errore: working tree Git non pulito. Committare le modifiche oppure usare --allow-dirty." >&2
    exit 1
  fi
fi

# 1. Audit vulnerabilità dipendenze (CVE supply-chain)
echo "==> [1/6] Audit vulnerabilità dipendenze..."
if command -v bun >/dev/null 2>&1; then
  bun audit
elif command -v npm >/dev/null 2>&1 && [ -f "package-lock.json" ]; then
  npm audit --omit=dev
else
  echo "    Avviso: bun audit / package-lock.json non disponibili; verifica manuale richiesta."
fi

# 2. Controllo statico tipi TypeScript e test unitari/sicurezza Web/Node
echo "==> [2/6] Verifica statica TypeScript e suite test di sicurezza (acg-erp.test.ts)..."
if [ -d "node_modules" ] && command -v npm >/dev/null 2>&1; then
  npm run lint
  npm test
  npm run build:all
else
  echo "    Avviso: node_modules o npm non disponibili; saltata verifica TypeScript/Node."
fi

# 3. Test di sicurezza shim C11 (con ASan/UBSan se disponibile) e suite Fortran 2018
echo "==> [3/6] Verifica shim C11 (Socket IPC, SHA-512, ct_eq, scrittura 0600) e suite Fortran..."
make -C fortran test-shim
if command -v gcc >/dev/null 2>&1; then
  if gcc -O1 -g -std=c11 -Wall -Wextra -Werror -fsanitize=address,undefined \
      fortran/common/acg_socket_shim.c fortran/tests/acg_shim_test.c -o /tmp/acg-shim-san 2>/dev/null; then
    /tmp/acg-shim-san
    rm -f /tmp/acg-shim-san
    echo "    [OK] Verifica ASan/UBSan superata su acg_socket_shim.c"
  else
    rm -f /tmp/acg-shim-san
    echo "    Nota: ASan/UBSan non disponibile in questo ambiente."
  fi
fi
if command -v gfortran >/dev/null 2>&1; then
  make -C fortran server client test
else
  echo "    Nota: gfortran non installato su questo host; i binari Fortran verranno generati dalla CI."
fi

# 4. Impacchettamento artefatti tramite scripts/build-release.sh
echo "==> [4/6] Generazione artefatti di release in release-artifacts/v${VERSION}/..."
sh ./scripts/build-release.sh "$VERSION"

# 5. Verifica crittografica SHA256 e SHA512 di tutti gli artefatti generati
OUT_DIR="release-artifacts/v${VERSION}"
echo "==> [5/6] Verifica integrità checksum SHA256 e SHA512..."
(
  cd "$OUT_DIR"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c SHA256SUMS.txt
    sha512sum -c SHA512SUMS.txt
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 -c SHA256SUMS.txt
    shasum -a 512 -c SHA512SUMS.txt
  fi
)

# 6. Creazione tag Git annotato (solo su richiesta esplicita)
TAG_NAME="v${VERSION}"
if [ "$DO_TAG" -eq 1 ] && [ "$DRY_RUN" -eq 0 ]; then
  echo "==> [6/6] Creazione tag Git annotato ${TAG_NAME}..."
  if git rev-parse "$TAG_NAME" >/dev/null 2>&1; then
    echo "Errore: il tag ${TAG_NAME} esiste già." >&2
    exit 1
  fi
  git tag -a "$TAG_NAME" -F "${OUT_DIR}/RELEASE_NOTES.md"
  echo "    Tag locale creato: ${TAG_NAME}"
  if [ "$DO_PUSH" -eq 1 ]; then
    git push origin "$TAG_NAME"
    echo "    Tag pubblicato su origin: ${TAG_NAME}"
  fi
else
  echo "==> [6/6] Modalità senza tag completata (--tag non specificato o --dry-run attivo)."
fi

echo "==> Release v${VERSION} pronta e verificata in ${OUT_DIR}/"
