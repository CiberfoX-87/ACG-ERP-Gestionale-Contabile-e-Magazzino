# Guida ai Contributi — ACG ERP

Grazie per contribuire a **ACG ERP**. Il sistema è progettato come **applicazione monolitica in Rust** composta da un binario server monolitico (`acg-server`) in ascolto su **Socket IPC nativo** (`unix://` o `tcp://`, senza alcun webserver HTTP) e da un client terminale monolitico (`acg-pdl`) per le postazioni di lavoro (PDL).

La compilazione ed esecuzione **locale diretta** è il percorso primario su Linux, Windows e macOS; Docker è strettamente opzionale.

---

## 1. Compilazione ed Esecuzione Locale (Senza Webserver, Senza Docker)

Requisiti: **Rust & Cargo `>= 1.78`** e toolchain di sistema (`gcc`/`clang` su Linux, Visual Studio 2022 MSVC su Windows, Xcode Command Line Tools su macOS).

### Avvio Rapido Monolitico dalla Root
```sh
./configure --prefix=/usr/local --release
make build-local
```

### A. Server Monolitico Rust (`./rust-server/` -> `acg-server`)
```sh
cd rust-server
cp .env.example .env
# Impostare ACG_SOCKET_ADDR (es. unix:///tmp/acg-erp.sock o tcp://127.0.0.1:9443),
# ACG_PDL_TOKEN (>= 16 car.), BLIND_INDEX_HMAC_KEY (>= 32 car.) e GPG_RECIPIENT
./configure --prefix=/usr/local --release
make build
make test
make run
```
Nota: con `DATABASE_URL=file://./data/acg-monolith-vault.dat` (predefinito) il server opera in modalità **completamente monolitica** senza alcun database esterno; impostando `DATABASE_URL=mysql://...` si abilita la persistenza enterprise su MariaDB/MySQL.

### B. Client Terminale Monolitico PDL (`./client/` -> `acg-pdl`)
```sh
cd client
cp pdl-config.toml.example pdl-config.toml
# Impostare socket_addr = "unix:///tmp/acg-erp.sock" (o "tcp://127.0.0.1:9443") e auth_token
cargo build --release
./target/release/acg-pdl --check
./target/release/acg-pdl
```
Script e progetti dedicati per piattaforma:
- **Linux**: `cd client/linux && ./build-linux.sh --release`
- **Windows (MSVC)**: `client\windows\AcgErpClient.sln` o `client\windows\build-windows.bat build Release x64`
- **macOS (Xcode)**: `client/apple/AcgErpClient.xcodeproj` o `cd client/apple && ./build-macos.sh --release --universal`

---

## 2. Convenzione Obbligatoria: Tutti i Messaggi di Commit in Italiano

**Ogni messaggio di commit del repository deve essere scritto in italiano** (titolo, eventuale corpo esplicativo e note di rilascio).

### Attivazione template e controllo automatico locale
Eseguendo `./configure` (oppure manualmente in Git):
```sh
git config commit.template .gitmessage
git config core.hooksPath .githooks
chmod +x .githooks/commit-msg
```

### Formato consigliato
```text
<tipo>(<ambito>): <descrizione sintetica in italiano all'infinito o participio>
```

Tipi principali:
- `feat`: nuova funzionalità (es. `feat(socket): aggiunto comando RPC liquidazione IVA`)
- `fix`: correzione anomalia o bug (es. `fix(magazzino): corretto calcolo CMP su rettifiche`)
- `sicurezza`: mitigazioni, hardening, NIS2, GDPR, PQC (es. `sicurezza(socket): limite frame anti-DoS e verifica token a tempo costante`)
- `build`: compilazione locale, script, `configure`, `Makefile` o Docker opzionale
- `docs`: documentazione, commenti sorgente, `README.md`, `CHANGELOG.md`
- `test`: aggiunta o aggiornamento test automatici Rust
- `refactor`: miglioramento strutturale codice senza cambio funzionale
- `chore`: manutenzione generale e workflow CI/CD

---

## 3. Verifiche Prima della Pull Request
1. `bun install --frozen-lockfile && bun audit && npm run lint && npm test && npm run build && npm run build:server`
2. `diff -ru rust-server/crates/shared client/crates/shared` (deve restituire 0 differenze)
3. `cd rust-server && cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
4. `cd client && cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
5. Verificare che nessun server HTTP (`axum`, `reqwest`, `tower-http`) sia stato reintrodotto nei crate Rust e che ogni schermata menu esponga al massimo 4 voci selezionabili.
