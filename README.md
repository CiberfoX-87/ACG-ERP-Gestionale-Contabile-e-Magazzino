# ACG ERP — Gestionale Contabile e Magazzino (Client / Server)

Sistema gestionale aziendale modulare in architettura **Client / Server** per contabilità generale, fatturazione elettronica **SDI** (FatturaPA v1.2.2) con gestione **Reverse Charge**, documenti di trasporto (DDT), magazzino con lettore **barcode**, importazione **CSV fino a 300 MB** con mappatura colonne personalizzabile, scadenzario clienti/fornitori e generazione **PDF** per fatture di cortesia, DDT, prima nota, mastrini e bilanci.

---

## Indice

1. [Architettura del Repository](#architettura-del-repository)
2. [Requisiti di Sistema](#requisiti-di-sistema)
3. [Configurazione del Server e Password Amministratore](#configurazione-del-server-e-password-amministratore)
4. [Compilazione con `configure` e `Makefile`](#compilazione-con-configure-e-makefile)
5. [Compilazione Client PDL (`./client/`) per Piattaforma](#compilazione-client-pdl-client-per-piattaforma)
   - [Linux (Shell)](#linux-shell)
   - [Windows (Visual Studio 2022 / MSVC)](#windows-visual-studio-2022--msvc)
   - [Apple macOS (Xcode / Universal Binary)](#apple-macos-xcode--universal-binary)
6. [Server Rust + MariaDB + Cifratura GPG (`./rust-server/`)](#server-rust--mariadb--cifratura-gpg-rust-server)
7. [Configurazione Client PDL (`pdl-config.toml`)](#configurazione-client-pdl-pdl-configtoml)
8. [Funzionalità Principali](#funzionalità-principali)
9. [Sicurezza e Hardening](#sicurezza-e-hardening)
10. [Test e Verifica](#test-e-verifica)

---

## Architettura del Repository

```text
.
├── configure                 # Configuratore root (rileva Node.js, npm, Cargo e delega a client/)
├── Makefile                  # Build orchestrata: web, client, server-rust, test, lint, install
├── server.ts                 # Server Express + middleware sicurezza + API REST + frontend Vite
├── server/                   # Persistenza locale server.ts, autenticazione admin e test unitari
├── config/
│   ├── admin.config.example.json  # Modello configurazione password amministratore
│   └── admin.config.json          # File locale escluso da Git con credenziali admin
├── src/                      # Frontend React/TypeScript (interfaccia terminale PDL + motori CSV/PDF/SDI)
├── client/                   # Cartella dedicata al client nativo PDL in Rust (`acg-pdl`)
│   ├── configure             # Configuratore specifico client PDL (genera client/config.mk)
│   ├── Makefile              # Target build, debug, release, test, clippy, fmt, install, clean
│   ├── Cargo.toml            # Workspace autonomo client PDL
│   ├── pdl-config.toml.example
│   ├── crates/shared/        # Modelli condivisi, validazione P.IVA/SDI, motore contabile
│   ├── src/                  # Codice sorgente TUI (`ratatui`/`crossterm`) e client HTTP/TLS
│   ├── linux/                # Script compilazione/installazione Linux e file `.desktop`
│   ├── windows/              # Soluzione Visual Studio (`AcgErpClient.sln`, `.vcxproj`, `.bat`)
│   └── apple/                # Progetto Xcode (`AcgErpClient.xcodeproj`, `.xcconfig`, `build-macos.sh`)
└── rust-server/              # Implementazione server ad alte prestazioni in Rust + MariaDB + GPG
```

---

## Requisiti di Sistema

### Componenti Web & Server Node.js
- **Node.js** `>= 20` e **npm** (oppure **Bun**).
- Porta `3000` disponibile per l'avvio tramite `npm run dev` / `npm start`.

### Client Nativo PDL (`./client/`) e Server Rust (`./rust-server/`)
- **Rust & Cargo** (`>= 1.78`, installabile tramite [rustup](https://rustup.rs/)).
- **Linux**: `gcc`/`clang`, `make`, `install`, e toolchain standard POSIX.
- **Windows**: Microsoft Visual Studio 2022 (workload *Sviluppo di applicazioni desktop con C++*) con linker MSVC `link.exe` e target Rust `x86_64-pc-windows-msvc` (o `aarch64-pc-windows-msvc`).
- **Apple macOS**: Xcode 15+ (Command Line Tools), `lipo` per pacchetti Universal Binary (`aarch64-apple-darwin` + `x86_64-apple-darwin`).
- **Server Rust/MariaDB**: MariaDB `10.11+` / `11.x` e `gpg` (`GnuPG 2.x`) per la cifratura a riposo dei record sensibili.

---

## Configurazione del Server e Password Amministratore

Copiare il modello `.env.example` in `.env` (o configurare le variabili d'ambiente sul sistema):

```sh
cp .env.example .env
```

### Configurazione Password Amministratore via File Dedicato

La password richiesta nella sezione **Personalizzazione** (modifica Nome Sistema, Partita IVA, Ragione Sociale, banche d'appoggio, prefissi documento e motore colonne CSV) viene risolta in ordine di priorità:

1. **File dedicato** (`config/admin.config.json`, oppure percorso personalizzato tramite variabile `ADMIN_CONFIG_FILE`):
   ```sh
   cp config/admin.config.example.json config/admin.config.json
   ```
   Modificare `config/admin.config.json` impostando **o** la password in chiaro (che il server verifica in memoria) **oppure** una coppia pre-calcolata `scrypt` (`adminPasswordHash` + `salt`):
   ```json
   {
     "adminPassword": "NuovaPasswordSicura!2025"
   }
   ```
   Il file viene monitorato automaticamente alla lettura: ogni salvataggio diventa attivo alla richiesta successiva senza riavviare il server.
2. **Variabile d'ambiente** `ADMIN_PASSCODE`, usata con priorità massima se impostata sul server.
3. **Primo avvio / Claim iniziale**: se né `ADMIN_PASSCODE` né `config/admin.config.json` sono valorizzati, l'amministratore può impostare la prima password direttamente dalla sezione **Personalizzazione**.

---

## Compilazione con `configure` e `Makefile`

### Configurazione Root (Web + Client PDL)

```sh
./configure --prefix=/usr/local --release
make all        # Compila il bundle web (e ./client/ se cargo e' installato)
make test       # Esegue i test unitari TypeScript (e cargo test se disponibile)
make lint       # Esegue tsc --noEmit
sudo make install
```

Opzioni supportate da `./configure` e `./client/configure`:
- `--prefix=DIR`: directory di installazione base (predefinita `/usr/local`).
- `--release`: build ottimizzata (predefinita).
- `--debug`: build con simboli di debug.
- `--target=TRIPLE`: target Rust specifico per cross-compilazione.

### Compilazione Esclusiva del Client PDL (`./client/`)

```sh
cd client
./configure --prefix=/opt/acg-pdl --release
make build
make test
sudo make install
```

Target principali di `client/Makefile`: `build`, `debug`, `release`, `test`, `check`, `clippy`, `fmt`, `install`, `uninstall`, `clean`.

---

## Compilazione Client PDL (`./client/`) per Piattaforma

### Linux (Shell)

```sh
cd client/linux
./build-linux.sh --release
./install-linux.sh --prefix=/usr/local
```

Lo script `install-linux.sh` installa:
- l'eseguibile in `<PREFIX>/bin/acg-pdl`;
- il profilo utente iniziale `~/.config/acg-pdl/config.toml` con permessi `0600`;
- la voce desktop `~/.local/share/applications/acg-pdl.desktop`.

Per cross-compilazione ARM64 su Linux:
```sh
./build-linux.sh --release --target=aarch64-unknown-linux-gnu
```

### Windows (Visual Studio 2022 / MSVC)

1. Installare Rust (`rustup-init.exe`) con target `x86_64-pc-windows-msvc` (o `aarch64-pc-windows-msvc`).
2. Aprire **`client/windows/AcgErpClient.sln`** in **Visual Studio 2022** e selezionare la configurazione `Release | x64` (oppure `Debug | x64` / `Release | ARM64`), quindi **Compila -> Compila soluzione**.
3. In alternativa, da *Developer Command Prompt for VS 2022*:
   ```bat
   cd client\windows
   build-windows.bat build Release x64
   ```
   Il binario risultante e il file di esempio configurazione vengono copiati in `client\windows\bin\Release-x64\acg-pdl.exe`.

### Apple macOS (Xcode / Universal Binary)

1. Aprire **`client/apple/AcgErpClient.xcodeproj`** in **Xcode**, scegliere lo schema `AcgErpClient` (`Release` o `Debug`) ed eseguire **Product -> Build** (`Cmd+B`).
2. Da terminale macOS è inoltre possibile generare un binario universale `arm64 + x86_64` (richiede entrambi i target `rustup target add aarch64-apple-darwin x86_64-apple-darwin`):
   ```sh
   cd client/apple
   ./build-macos.sh --release --universal
   ```

---

## Server Rust + MariaDB + Cifratura GPG (`./rust-server/`)

Per ambienti multi-postazione su database relazionale cifrato:

```sh
cd rust-server
cp .env.example .env
# Impostare DATABASE_URL, ACG_PDL_TOKEN, BLIND_INDEX_HMAC_KEY (>= 32 byte) e GPG_RECIPIENT
cargo run --release -p acg-server
```

Oppure tramite container:
```sh
cd rust-server/deploy
docker compose up -d --build
```

---

## Configurazione Client PDL (`pdl-config.toml`)

Copiare `client/pdl-config.toml.example` nel percorso di configurazione del proprio sistema:
- **Linux / macOS**: `~/.config/acg-pdl/config.toml` (permessi `0600`)
- **Windows**: `%APPDATA%\ACG-ERP\pdl-config.toml`

Parametri supportati:
```toml
server_url = "https://192.168.1.10:8443"
workstation_id = "PDL-CONTAB01"
user_id = "CONTAB01"
auth_token = "TOKEN_AZIENDALE_SICURO"
timeout_secs = 15
```

Il salvataggio dal terminale (`--signon`) applica automaticamente permessi `0600` su sistemi POSIX e valida rigorosamente schema `http://`/`https://` e identificatori PDL.

---

## Funzionalità Principali

- **Contabilità & Prima Nota**: registrazione movimenti in partita doppia, controllo automatico quadratura Dare/Avere, generazione PDF prima nota, mastrini di conto e bilancio di verifica.
- **Fatturazione Elettronica SDI & Reverse Charge**: generazione XML FatturaPA v1.2.2, validazione preventiva, tracciamento invio e notifiche (`RC`, `NS`, `MC`, `NE`), gestione natura IVA `N6.x` con autofattura e inversione contabile, stampa fattura di cortesia in PDF.
- **Magazzino, Barcode & DDT**: giacenze multi-deposito, sottoscorta, carico/scarico tramite scanner barcode a emulazione tastiera (HID) o inserimento manuale, emissione DDT e stampa PDF.
- **Importazione CSV fino a 300 MB**: upload chunked con coda limitata, autodetect separatore, e mappatura personalizzabile delle colonne per anagrafiche clienti/fornitori e articoli.
- **Motore di Personalizzazione Protetto**: gestione Ragione Sociale, Partita IVA (con verifica formale cifra di controllo), Codice Fiscale, regime fiscale, denominazione sistema, banche d'appoggio multiple (`IBAN`/`ABI`/`CAB`/`BIC`), layout colonne CSV e stampe PDF.

---

## Sicurezza e Hardening

- **Prevenzione Path Traversal e Esposizione File**: il server Express normalizza e blocca ogni accesso diretto a `/config`, `/data`, `/server`, `/client`, `/rust-server`, `/Makefile`, `/configure` e file nascosti (`.env*`, `.git`).
- **Autenticazione Amministratore & Protezione Brute-Force**: verifica temporizzata costante con `crypto.scrypt` / `timingSafeEqual` e blocco automatico dopo 5 tentativi errati in 60 secondi (`CPF9108`, HTTP `429`).
- **Sanitizzazione Input & Header Sicurezza**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Cache-Control: no-store` su API, limiti payload chunked e validazione header PDL (`[A-Z0-9_-]{1,32}`).
- **Server Rust & Client PDL**: query SQL interamente parametrizzate (`sqlx::query!`), indici ciechi HMAC-SHA256 con chiave minima 32 byte, body limit esplicito, sanitizzazione sequenze di controllo ANSI sui messaggi remoti nel client TUI.

---

## Test e Verifica

```sh
# Test unitari parser CSV, motore contabile, SDI, validazioni e auth admin
make test

# Verifica tipi TypeScript
make lint

# Build produzione frontend
make web
```
