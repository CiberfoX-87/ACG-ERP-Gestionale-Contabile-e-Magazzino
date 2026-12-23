# Guida ai Contributi — ACG ERP

Grazie per contribuire a **ACG ERP** (`v3.1.0`). Il progetto offre sia il monolite **Fortran 2018** (`gfortran` + shim C11 portabile) su **Socket IPC nativo** (`unix://` o `tcp://`), sia il runtime Web/Node auto-contenuto a **zero librerie runtime esterne** (`server.ts`, `src/App.tsx`, `acg-erp.test.ts`), senza dipendenza obbligatoria da Docker.

---

## 1. Compilazione e Test Locali

Requisiti Fortran: `gfortran`, `gcc` e `make` (Linux `apt install gfortran gcc make`, Windows MSYS2 UCRT64 `mingw-w64-ucrt-x86_64-gcc-fortran`, macOS `brew install gcc`).
Requisiti Web/Node: Node.js `>= 22` o Bun.

```sh
# Monolite Fortran 2018
./configure --prefix=/usr/local --release
make build-local
make test

# Runtime Web/Node zero-dipendenze
bun install --frozen-lockfile
npm test
npm run build:all
```

Script di build dedicati per il client PDL Fortran:
- **Linux**: `cd client/linux && ./build-linux.sh --release`
- **Windows**: `client\windows\build-windows.bat build Release x64`
- **macOS**: `cd client/apple && ./build-macos.sh --release`

---

## 2. Convenzione Obbligatoria: Messaggi di Commit in Italiano

Ogni messaggio di commit deve essere scritto in italiano (`.gitmessage` e `.githooks/commit-msg` attivati automaticamente da `./configure`).

Formati consigliati: `feat(fortran): ...`, `fix(socket): ...`, `sicurezza(audit): ...`, `build(makefile): ...`, `docs(readme): ...`.

---

## 3. Verifiche Prima della Pull Request o del Rilascio
1. `sh ./releaser.sh 3.1.0 --dry-run` (esegue `bun audit`, `npm run lint`, `npm test`, `npm run build:all`, `test-shim`, `ASan/UBSan`, packaging e verifica `SHA256SUMS`/`SHA512SUMS`; consultare `RELEASE.md`).
2. `make -C fortran server client test` sugli host in cui è installato `gfortran`.
3. Non introdurre file TypeScript sparsi o nuove librerie runtime esterne senza motivazione approvata: logica backend in `/server.ts`, logica frontend condivisa in `/src/App.tsx` e test in `/acg-erp.test.ts`.
