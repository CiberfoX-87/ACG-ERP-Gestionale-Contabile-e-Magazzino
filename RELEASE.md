# Guida al Rilascio (Releaser) — ACG ERP

Questo documento descrive come verificare, impacchettare e pubblicare una nuova versione di **ACG ERP** utilizzando lo script dedicato [`releaser.sh`](./releaser.sh) e la pipeline GitHub Actions.

---

## 1. Utilizzo Rapido di `releaser.sh`

```sh
# Dry-run completo: audit dipendenze, test, ASan/UBSan, build, archivi e verifica checksum
sh ./releaser.sh 3.1.0 --dry-run

# Creazione pacchetti locali + tag Git annotato locale v3.1.0
sh ./releaser.sh 3.1.0 --tag

# Pubblicazione esplicita del tag su GitHub (avvia .github/workflows/release.yml)
sh ./releaser.sh 3.1.0 --tag --push
```

Opzioni supportate:
- `--tag` — crea il tag annotato `v<VERSIONE>` utilizzando `RELEASE_NOTES.md` estratto da `CHANGELOG.md`.
- `--push` — pubblica il tag su `origin` (richiede `--tag`).
- `--dry-run` — esegue tutti i controlli e genera gli archivi senza creare tag o push.
- `--allow-dirty` — consente l'esecuzione anche con modifiche locali non ancora committate.

---

## 2. Controlli Automatici Eseguiti dal Releaser

1. **Audit Vulnerabilità Dipendenze**: esegue `bun audit` (o `npm audit --omit=dev` se presente `package-lock.json`).
2. **Qualità & Sicurezza Web/Node**: esegue `npm run lint`, `npm test` (`acg-erp.test.ts`, 21 test) e `npm run build:all` (`vite build` + `esbuild server.ts`).
3. **Sicurezza Shim C11 & Fortran 2018**: esegue `make -C fortran test-shim`, la verifica memoria `ASan/UBSan` su `fortran/common/acg_socket_shim.c` (se supportata da `gcc`) e, dove è installato `gfortran`, la compilazione e suite `make -C fortran server client test`.
4. **Impacchettamento**: invoca `scripts/build-release.sh <VERSIONE>` creando in `release-artifacts/v<VERSIONE>/`:
   - `acg-erp-native-sources-v<VERSIONE>.tar.gz` (sorgenti completi Fortran 2018, script piattaforma, `releaser.sh`, documentazione).
   - `acg-erp-web-zero-deps-v<VERSIONE>.tar.gz` (bundle `dist/` + `dist-server/server.mjs` zero-dipendenze runtime).
   - `acg-erp-fortran-v<VERSIONE>-<os>-<arch>.tar.gz` (binari monolitici `acg-server` e `acg-pdl`, se `gfortran` è presente).
   - `RELEASE_NOTES.md`, `SHA256SUMS.txt`, `SHA512SUMS.txt`.
5. **Verifica Integrità**: convalida immediatamente ogni archivio tramite `sha256sum -c` e `sha512sum -c`.

---

## 3. Release Multipiattaforma su GitHub Actions

Al push di un tag `v*.*.*` (oppure avvio manuale `workflow_dispatch`), `.github/workflows/release.yml` compila e pubblica automaticamente:
- **Linux `x86_64`**: `acg-server` + `acg-pdl` (`gfortran` + `gcc`).
- **Windows `x64` (MSYS2 UCRT64)**: eseguibili statici autonomi `acg-server.exe` + `acg-pdl.exe` (`-static -static-libgfortran -static-libgcc -Wl,--stack,16777216 -lws2_32`).
- **macOS (`arm64` / `x86_64`)**: `acg-server` + `acg-pdl` via Homebrew GCC.
- **Archivio sorgenti + checksum `SHA256SUMS.txt` / `SHA512SUMS.txt`**.

---

## 4. Verifica dei Checksum dopo il Download

```sh
sha256sum -c SHA256SUMS.txt
sha512sum -c SHA512SUMS.txt
```
