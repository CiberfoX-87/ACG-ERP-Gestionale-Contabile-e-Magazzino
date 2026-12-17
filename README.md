# ACG ERP — Applicazione Monolitica Rust su Socket IPC (Client / Server)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Rust Monolith](https://img.shields.io/badge/Architecture-Monolithic%20Rust%20Socket%20IPC-orange.svg)](#architettura-monolitica-su-socket)
[![Post-Quantum Ready](https://img.shields.io/badge/Crypto-AES256%20%2B%20HMAC--SHA512%20%2B%20OpenPGP-green.svg)](#sicurezza-e-crittografia-a-riposo)
[![NIS2 & GDPR](https://img.shields.io/badge/Compliance-NIS2%20%26%20GDPR-cyan.svg)](#sicurezza-e-crittografia-a-riposo)

Sistema gestionale aziendale open source scritto interamente in **Rust** come **soluzione monolitica Client / Server basata su Socket IPC nativi** (`unix://` e `tcp://`), **senza alcun webserver HTTP**.

Sia il server (`acg-server`) sia il client terminale PDL (`acg-pdl`) vengono compilati localmente come eseguibili monolitici autonomi e comunicano tramite un protocollo binario a frame con lunghezza prefissata.

---

## Indice

1. [Architettura Monolitica su Socket](#architettura-monolitica-su-socket)
2. [Requisiti di Sistema](#requisiti-di-sistema)
3. [Compilazione ed Esecuzione Locale (Senza Docker)](#compilazione-ed-esecuzione-locale-senza-docker)
4. [Uso Opzionale con Docker](#uso-opzionale-con-docker)
5. [Configurazione del Server Monolitico (`acg-server`)](#configurazione-del-server-monolitico-acg-server)
6. [Compilazione Client PDL (`acg-pdl`) per Piattaforma](#compilazione-client-pdl-acg-pdl-per-piattaforma)
7. [Funzionalità Contabili & Tasti Funzione `F1`–`F12`](#funzionalità-contabili--tasti-funzione-f1f12)
8. [Sicurezza e Crittografia a Riposo](#sicurezza-e-crittografia-a-riposo)
9. [Release Multipiattaforma GitHub & Build Locale](#release-multipiattaforma-github--build-locale)
10. [Convenzioni Commit in Italiano, Licenza e Contributi](#convenzioni-commit-in-italiano-licenza-e-contributi)

---

## Architettura Monolitica su Socket

```text
+-----------------------------------+        Socket IPC Binario         +--------------------------------------+
|    Client Monolitico PDL          |    [u32 len][Payload JSON UTF-8]  |     Server Monolitico Rust           |
|    `./client/` -> `acg-pdl`       | <===============================> |     `./rust-server/` -> `acg-server` |
|  (TUI Ratatui / Crossterm F1-F12) |   unix:///tmp/acg-erp.sock        |  - Persistenza Monolitica Locale     |
+-----------------------------------+   oppure tcp://127.0.0.1:9443     |    (`file://.../acg-monolith-vault`) |
                                                                        |  - Oppure Enterprise MariaDB (`sqlx`)|
                                                                        |  - Cifratura GnuPG AES256 + SHA512   |
                                                                        +--------------------------------------+
```

### Struttura del Repository
```text
.
├── configure                  # Configuratore locale root (client/ + rust-server/ + hook commit IT)
├── Makefile                   # Compilazione ed esecuzione locale prioritaria senza Docker
├── .gitmessage                # Template obbligatorio per messaggi di commit in italiano
├── .githooks/commit-msg       # Hook Git di controllo automatico commit in italiano
├── CONTRIBUTING.md            # Guida contributori e verifiche locali Rust
├── rust-server/               # Server monolitico Rust `acg-server` (Socket IPC Unix/TCP, NO HTTP)
│   ├── configure & Makefile   # Build e avvio locale senza Docker
│   ├── crates/shared/         # Modelli contabili, bilancio CEE, IVA, protocollo binario socket
│   ├── crates/server/         # Listener socket, auth token constant-time, GnuPG, LocalMonolith & MariaDB
│   └── deploy/                # Dockerfile / docker-compose opzionali (Socket TCP 9443)
├── client/                    # Client terminale monolitico PDL `acg-pdl` (Linux / Windows / macOS)
│   ├── configure & Makefile   # Build POSIX locale
│   ├── crates/shared/         # Stesso crate protocollo socket e motore contabile/IVA
│   ├── linux/                 # Script shell Linux e lanciatore desktop
│   ├── windows/               # Soluzione Visual Studio 2022 (`AcgErpClient.sln`, MSVC x64/ARM64)
│   └── apple/                 # Progetto Xcode (`AcgErpClient.xcodeproj`) e script Universal Binary
├── scripts/build-release.sh   # Impacchettatore release locale + checksum SHA256/SHA512
├── .github/                   # Workflow CI/Release multipiattaforma & Issue Templates
├── LICENSE                    # Apache License 2.0
├── CODE_OF_CONDUCT.md         # Contributor Covenant v2.1
├── SECURITY.md                # Coordinated Vulnerability Disclosure & postura crittografica
└── CHANGELOG.md               # Storico versioni Keep a Changelog
```

---

## Requisiti di Sistema

- **Rust & Cargo** (`>= 1.78`, installabile tramite [rustup](https://rustup.rs/)).
- **Linux**: `gcc`/`clang`, `make`, `install`, e toolchain standard POSIX.
- **Windows**: Microsoft Visual Studio 2022 (workload *Sviluppo di applicazioni desktop con C++*) con linker MSVC e target `x86_64-pc-windows-msvc` / `aarch64-pc-windows-msvc`.
- **Apple macOS**: Xcode 15+ (Command Line Tools) e `lipo` per Universal Binary (`arm64` + `x86_64`).
- **GnuPG (`gpg` 2.x)**: richiesto in produzione per cifrare i record OpenPGP a riposo.
- **MariaDB 10.11+ / 11.x** *(opzionale)*: necessario solo se si sceglie `DATABASE_URL=mysql://...`; in modalità predefinita **Archivio Monolitico Locale** (`file://./data/acg-monolith-vault.dat`) non serve alcun database server esterno.

---

## Compilazione ed Esecuzione Locale (Senza Docker)

Tutto il sistema viene compilato ed eseguito direttamente sull'host in formato nativo, senza webserver e senza container obbligatori:

### 1. Configurazione e Compilazione Completa
```sh
./configure --prefix=/usr/local --release
make build-local
```
Vengono generati due binari monolitici standalone:
- **`./rust-server/target/release/acg-server`** (Server monolitico su Socket IPC)
- **`./client/target/release/acg-pdl`** (Client terminale monolitico PDL)

Per installare nel sistema (`/usr/local/bin/acg-server` e `/usr/local/bin/acg-pdl`):
```sh
sudo make install PREFIX=/usr/local
```

### 2. Avvio Rapido Locale su Unix Socket (Senza DB Esterno)
Terminale 1 — Server monolitico:
```sh
cd rust-server
cp .env.example .env
# Impostare ACG_PDL_TOKEN (>=16 car.), BLIND_INDEX_HMAC_KEY (>=32 car.) e GPG_RECIPIENT
# (oppure ACG_ALLOW_INSECURE_DEV=true solo in sviluppo locale isolato)
make run
```
Terminale 2 — Client monolitico PDL:
```sh
cd client
cp pdl-config.toml.example pdl-config.toml
cargo run --release -- --socket unix:///tmp/acg-erp.sock --token "IL_TUO_ACG_PDL_TOKEN"
```
Verifica rapida connettività socket (exit code `0` = OK):
```sh
./client/target/release/acg-pdl --check --socket unix:///tmp/acg-erp.sock --token "IL_TUO_ACG_PDL_TOKEN"
```

---

## Uso Opzionale con Docker

Docker è **strettamente opzionale** ed espone esclusivamente la porta **TCP Socket 9443** (nessuna porta web/HTTP):
```sh
make docker-up     # Avvia acg-server su tcp://0.0.0.0:9443 (+ MariaDB)
make docker-down   # Arresta i container
```
I client `acg-pdl` si collegano quindi con `--socket tcp://127.0.0.1:9443`.

---

## Configurazione del Server Monolitico (`acg-server`)

Variabili principali in `rust-server/.env`:
- **`ACG_SOCKET_ADDR`**:
  - Linux / macOS locale: `unix:///tmp/acg-erp.sock` (directory `0700`, file socket `0660`).
  - Rete LAN / Windows / Docker: `tcp://127.0.0.1:9443` (o `tcp://0.0.0.0:9443`).
  - Nota: eventuali URL `http://` o `https://` vengono rifiutati esplicitamente all'avvio (`CPF8033`).
- **`DATABASE_URL`**:
  - Predefinito monolitico autonomo: `file://./data/acg-monolith-vault.dat` (archivio locale atomico con permessi `0600`).
  - Enterprise MariaDB: `mysql://acg_srv:PASS@127.0.0.1:3306/acg_erp?ssl-mode=REQUIRED`.
- **`ACG_PDL_TOKEN`**: token di autenticazione condiviso obbligatorio (`>= 16` caratteri, politica fail-closed).
- **`BLIND_INDEX_HMAC_KEY`**: chiave segreta obbligatoria (`>= 32` caratteri) per blind index e integrità `HMAC-SHA512`.
- **`GPG_RECIPIENT` / `GPG_HOMEDIR` / `GPG_PASSPHRASE`**: chiave OpenPGP per cifratura a riposo `AES256/SHA512`.

---

## Compilazione Client PDL (`acg-pdl`) per Piattaforma

### Linux (Shell)
```sh
cd client/linux
./build-linux.sh --release
./install-linux.sh --prefix=/usr/local
```
Cross-compilazione ARM64: `./build-linux.sh --release --target=aarch64-unknown-linux-gnu`.

### Windows (Visual Studio 2022 / MSVC)
Aprire **`client/windows/AcgErpClient.sln`** in **Visual Studio 2022** (`Release | x64` o `Release | ARM64`), oppure da *Developer Command Prompt*:
```bat
cd client\windows
build-windows.bat build Release x64
```
Su Windows impostare `socket_addr = "tcp://INDIRIZZO_SERVER:9443"` in `%APPDATA%\ACG-ERP\pdl-config.toml`.

### Apple macOS (Xcode / Universal Binary)
Aprire **`client/apple/AcgErpClient.xcodeproj`** in **Xcode** oppure generare l'eseguibile Universal Binary (`arm64` + `x86_64`):
```sh
cd client/apple
./build-macos.sh --release --universal
```

---

## Funzionalità Contabili, Menu a Sottovoci (Max 4 Voci) & Tasti Funzione `F1`–`F12`

Tutti i menu operativi (sia sul terminale PDL `acg-pdl` sia nell'interfaccia Web React) sono organizzati in **sottovoci gerarchiche con al massimo 4 opzioni selezionabili per schermata** (`ACG000M` → `ACG010M` Contabilità, `MAG020M` Magazzino/Partner, `INT030M` Integrazioni, `SYS040M` Sistema): la digitazione `1–4` o i tasti `Su/Giù + INVIO` operano sul livello corrente, mentre i comandi diretti (`WRKPNT`, `WRKMAG`, `WRKFOR`, `WRKSCA`, `GO MAIN`) restano sempre accessibili.

| Tasto Funzione | Schermata / Azione PDL (`acg-pdl`) |
|---|---|
| `F1` | Guida interattiva mappa completa tasti funzione `F1`–`F12` |
| `F2` | Gestione Prima Nota e Partita Doppia (`WRKPNT`) |
| `F3` | Menu Principale (o Esci dalla schermata Sign-On Socket) |
| `F4` | Piano dei Conti e Saldi (o Test Connessione Socket RTT su Sign-On) |
| `F5` | Sincronizzazione archivi dal server tramite Socket IPC (`REFRESH`) |
| `F6` | Nuovo inserimento contestuale (Scrittura IVA / Movimento Magazzino / Partner SDI) |
| `F7` | Gestione Magazzino e Giacenze al Costo Medio Ponderato OIC 13 (`WRKMAG`) |
| `F8` | Anagrafica Fornitori/Clienti con controllo P.IVA / C.F. / SDI (o Salva Profilo PDL su Sign-On) |
| `F9` | Apertura schermata Connessione PDL / Sign-On |
| `F10` | Invio / Contabilizzazione form attivo o Saldo Partita Scadenzario |
| `F11` | Bilancio CEE (Art. 2424/2425 C.C.) con quadratura e Liquidazione IVA D.P.R. 633/72 |
| `F12` / `ESC` | Indietro al sottomenu/schermata precedente / Annulla |

---

## Sicurezza e Crittografia a Riposo

- **Zero Esposizione HTTP (Stack Rust Monolitico)**: protocollo RPC binario privato `[u32 big-endian][JSON]` su Unix Domain Socket o TCP Socket con limite massimo frame `2 MiB`, timeout I/O `30s` e limite connessioni concorrenti (`MAX_CONCURRENT_PDL_CONNECTIONS = 256` con risposta `CPF8016` a saturazione).
- **Verifica Identità PDL a Tempo Costante & Azioni Critiche Protette**: confronto token via `subtle::ConstantTimeEq`, normalizzazione identificativi `[A-Z0-9_-]{1,32}`, ripristino archivi (`POST /api/system/reset`) protetto da sessione amministratore Bearer e registrazione IP autorevole da socket remoto.
- **Crittografia a Riposo OpenPGP & HMAC-SHA512**: supporto chiavi GnuPG `AES-256` / `SHA-512` (incluse chiavi post-quantistiche Kyber/ML-KEM su GnuPG 2.5+), scritture atomiche file vault `0600`, pulizia RAII file temporanei (`TempFileGuard`) e blind index `HMAC-SHA512`.

---

## Release Multipiattaforma GitHub & Build Locale

Generazione pacchetti locali verificabili (`release-artifacts/v2.0.0/`):
```sh
sh ./scripts/build-release.sh 2.0.0
(cd release-artifacts/v2.0.0 && sha256sum -c SHA256SUMS.txt && sha512sum -c SHA512SUMS.txt)
```
Creando un tag `git tag v2.0.0 && git push origin v2.0.0`, il workflow `.github/workflows/release.yml` compila e pubblica automaticamente:
- **Linux (`x86_64` & `aarch64`)**: `acg-server` + `acg-pdl`
- **Windows (`x64` & `ARM64`)**: `acg-server.exe` + `acg-pdl.exe`
- **macOS (`arm64 + x86_64` Universal Binary)**: `acg-server` + `acg-pdl`
- **Archivio sorgenti nativi locali** e **immagine Docker opzionale su Socket TCP 9443**.

---

## Convenzioni Commit in Italiano, Licenza e Contributi

- **Tutti i messaggi di commit devono essere scritti in italiano** (template `.gitmessage` e hook `.githooks/commit-msg` attivati automaticamente da `./configure`). Consultare **[CONTRIBUTING.md](./CONTRIBUTING.md)**.
- Licenza Open Source: **[Apache License 2.0](./LICENSE)**.
- Codice di Condotta: **[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)**.
- Segnalazioni Sicurezza: **[SECURITY.md](./SECURITY.md)**.
