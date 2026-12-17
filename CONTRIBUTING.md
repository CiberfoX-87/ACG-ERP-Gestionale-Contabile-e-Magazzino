# Guida ai Contributi — ACG ERP

Grazie per contribuire a **ACG ERP**. Il progetto è realizzato in **Fortran 2018** (`gfortran` + shim C11 portabile) come soluzione monolitica Client/Server su **Socket IPC nativo** (`unix://` o `tcp://`), senza webserver HTTP né dipendenza obbligatoria da Docker.

---

## 1. Compilazione e Test Locali

Requisiti: `gfortran`, `gcc` e `make` (Linux `apt install gfortran gcc make`, Windows MSYS2 `mingw-w64-x86_64-gcc-fortran`, macOS `brew install gcc`).

```sh
./configure --prefix=/usr/local --release
make build-local
make test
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

## 3. Verifiche Prima della Pull Request
1. `make -C fortran server client test`
2. `bun install --frozen-lockfile && bun audit && npm run lint && npm test && npm run build && npm run build:server`
