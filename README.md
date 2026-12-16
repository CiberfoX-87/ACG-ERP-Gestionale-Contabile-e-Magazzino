# ACG ERP — Gestionale Contabile, Magazzino & Conformità (Client / Server)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Post-Quantum Ready](https://img.shields.io/badge/Crypto-ML--KEM--768%20%2B%20ML--DSA--65-green.svg)](#crittografia-quantum-ready)
[![NIS2 & GDPR](https://img.shields.io/badge/Compliance-NIS2%20%26%20GDPR-cyan.svg)](#conformità-nis2--gdpr-reg-ue-2016679)

Sistema gestionale aziendale open source in architettura **Client / Server** per contabilità generale italiana, fatturazione elettronica **SDI** (FatturaPA v1.2.2) con **Reverse Charge**, documenti di trasporto (**DDT**), magazzino con codici **OEM** e lettore **barcode**, importazione **CSV fino a 300 MB**, comunicazioni **Email SMTP / OAuth2**, **REST API** listini/SKU, simulatore **Autoricambi**, log tamper-evident **SHA3-512**, conformità **NIS2** & **GDPR** e crittografia **Quantum-Ready** (NIST FIPS 203 / 204).

---

## Indice

1. [Architettura del Repository](#architettura-del-repository)
2. [Requisiti di Sistema](#requisiti-di-sistema)
3. [Compilazione ed Esecuzione Locale (Senza Docker)](#compilazione-ed-esecuzione-locale-senza-docker)
4. [Uso Opzionale con Docker](#uso-opzionale-con-docker)
5. [Configurazione del Server e Password Amministratore](#configurazione-del-server-e-password-amministratore)
6. [Compilazione con `configure` e `Makefile`](#compilazione-con-configure-e-makefile)
7. [Compilazione Client PDL (`./client/`) per Piattaforma](#compilazione-client-pdl-client-per-piattaforma)
8. [Server Rust + MariaDB + Cifratura GPG (`./rust-server/`)](#server-rust--mariadb--cifratura-gpg-rust-server)
9. [Funzionalità Principali & Tasti Funzione `F1`–`F12`](#funzionalità-principali--tasti-funzione-f1f12)
10. [Crittografia Quantum-Ready](#crittografia-quantum-ready)
11. [Conformità NIS2 & GDPR (Reg. UE 2016/679)](#conformità-nis2--gdpr-reg-ue-2016679)
12. [Release Multipiattaforma GitHub & Build Locale](#release-multipiattaforma-github--build-locale)
13. [Convenzioni Commit in Italiano, Licenza e Sicurezza](#convenzioni-commit-in-italiano-licenza-e-sicurezza)

---

## Architettura del Repository

```text
.
├── Dockerfile                 # [Opzionale] Container produzione hardened multi-stage Node.js 22
├── docker-compose.yml         # [Opzionale] Orchestrazione server ERP con volumi e healthcheck
├── configure                  # Configuratore locale root (Node.js, npm, Cargo, client/, rust-server/)
├── Makefile                   # Compilazione e avvio locale prioritari (+ target Docker opzionali)
├── .gitmessage                # Template obbligatorio per messaggi di commit in italiano
├── .githooks/commit-msg       # Hook Git di verifica messaggi di commit in italiano
├── CONTRIBUTING.md            # Guida contributori, build locale senza Docker e policy commit
├── server.ts                  # Server Express + middleware sicurezza + API REST + frontend Vite
├── server/
│   ├── quantumCrypto.ts       # Vault ML-KEM-768 + X25519 + ML-DSA-65 + AES-256-GCM + SHA3-512
│   ├── auditLogger.ts         # Doppio stream audit APP / SYS_ADMIN con catena SHA3-512
│   ├── adminAuth.ts           # Auth amministratore scrypt (N=32768) + token HMAC-SHA3-512 + lockout
│   ├── mailService.ts         # Client SMTP (STARTTLS/SSL) & XOAUTH2 con segreti cifrati PQC1:
│   ├── externalApi.ts         # REST API inbound con scope SHA3-512 & connettori anti-SSRF
│   ├── nis2Compliance.ts      # Motore di valutazione NIS2 (Art. 21 & CSIRT Art. 23)
│   ├── gdprCompliance.ts      # Registro trattamenti Art. 30, Data Breach Art. 33, Retention Art. 5
│   └── database.ts            # Persistenza transazionale ERP, portabilità/oblio GDPR & simulazione auto
├── src/                       # Frontend React/TypeScript (terminale PDL, motori PDF/CSV/SDI)
├── client/                    # Client terminale nativo PDL in Rust (`acg-pdl`) per Linux/Windows/macOS
├── rust-server/               # Server Rust Axum + MariaDB (`HMAC-SHA512`) + GnuPG OpenPGP (con configure/Makefile)
├── scripts/build-release.sh   # Generatore pacchetti release locali + checksum SHA256/SHA512
├── .github/                   # Workflow CI/Release multipiattaforma, Issue Templates & PR Template
├── LICENSE                    # Licenza Open Source Apache-2.0
├── CODE_OF_CONDUCT.md         # Codice di Condotta Contributor Covenant v2.1
├── SECURITY.md                # Policy Coordinated Vulnerability Disclosure & postura PQC/NIS2
└── CHANGELOG.md               # Storico versioni Keep a Changelog
```

---

## Requisiti di Sistema

### Componenti Web & Server Node.js (Compilazione ed Esecuzione Locale)
- **Node.js** `>= 20` (raccomandato `22 LTS`) e **npm**. Docker **non è necessario** per compilare né per eseguire l'ERP.
- Porta `3000` disponibile per l'avvio tramite `npm run dev` / `make run-local`.

### Client Nativo PDL (`./client/`) e Server Rust (`./rust-server/`)
- **Rust & Cargo** (`>= 1.78`, installabile tramite [rustup](https://rustup.rs/)).
- **Linux**: `gcc`/`clang`, `make`, `install`, e toolchain standard POSIX.
- **Windows**: Microsoft Visual Studio 2022 (workload *Sviluppo di applicazioni desktop con C++*) con linker MSVC e target Rust `x86_64-pc-windows-msvc` / `aarch64-pc-windows-msvc`.
- **Apple macOS**: Xcode 15+ (Command Line Tools), `lipo` per pacchetti Universal Binary (`aarch64-apple-darwin` + `x86_64-apple-darwin`).
- **Server Rust/MariaDB**: MariaDB `10.11+` / `11.x` e `gpg` (`GnuPG 2.x`) installati localmente o su host dedicato.

---

## Compilazione ed Esecuzione Locale (Senza Docker)

L'intero gestionale è progettato per essere compilato, testato ed eseguito **direttamente in locale** senza containerizzazione:

### Modalità 1 — Sviluppo / Uso Rapido Node.js
```sh
npm install
cp .env.example .env
npm run dev          # Avvia frontend + backend su http://127.0.0.1:3000
```

### Modalità 2 — Compilazione Locale Standalone (Produzione Senza Docker)
```sh
npm install
cp .env.example .env
npm run build:all    # Compila UI (dist/) e server Node.js standalone (dist-server/server.mjs)
npm run start:local  # Avvia il server compilato localmente su http://127.0.0.1:3000
```
Oppure tramite `configure` + `Makefile` (compila in automatico anche client PDL e server Rust se `cargo` è presente):
```sh
./configure --prefix=/usr/local --release
make build-local
make run-local
```
Per installare sul sistema (`acg-erp-server` + asset web + eventuali binari nativi in `/usr/local/bin`):
```sh
sudo make install PREFIX=/usr/local
```

---

## Uso Opzionale con Docker

Docker è **un'opzione facoltativa** per chi preferisce il deployment in container isolati; non sostituisce la compilazione locale:

```sh
# Avvio opzionale con Docker Compose (porta 3000, volume persistente acg_erp_data, non-root user)
make docker-up

# Oppure build manuale immagine
docker build -t acg-erp-server:2.0.0 -f Dockerfile .
docker run -d --name acg-erp-server -p 3000:3000 \
  -e ADMIN_PASSCODE="LaTuaPasswordSicura!" \
  -e CRYPTO_MASTER_KEY="ChiaveMasterAlmeno32ByteSegreti!" \
  -v acg_erp_data:/app/data \
  acg-erp-server:2.0.0
```

---

## Configurazione del Server e Password Amministratore

Copiare `.env.example` in `.env` e valorizzare i segreti infrastrutturali:
- `ADMIN_PASSCODE`: password amministratore (priorità massima, oppure file dedicato `config/admin.config.json` / claim al primo avvio).
- `CRYPTO_MASTER_KEY`: chiave master (min. 32 caratteri) per il vault `AES-256-GCM` + `ML-KEM-768` (se assente, viene generata automaticamente e salvata in `data/acg-pqc-vault.json` con permessi `0600`).
- `LOG_HMAC_KEY`: segreto dedicato opzionale per la catena `HMAC-SHA3-512` dei log audit.
- `MAIL_SMTP_PASS`, `MAIL_OAUTH_CLIENT_SECRET`, `MAIL_OAUTH_REFRESH_TOKEN`: segreti opzionali iniziali per SMTP/OAuth2.

---

## Compilazione con `configure` e `Makefile`

```sh
./configure --prefix=/usr/local --release
make build-local   # Compila UI Web + Server Node.js (+ client/ e rust-server/ se Cargo presente)
make run-local     # Avvia localmente il server Node.js compilato (senza Docker)
make test          # Esegue i test unitari TypeScript (e Rust se disponibile)
make lint          # Esegue tsc --noEmit
make release       # Crea archivi release locali e checksum SHA256/SHA512
```

---

## Compilazione Client PDL (`./client/`) per Piattaforma

### Linux (Shell)
```sh
cd client/linux
./build-linux.sh --release
./install-linux.sh --prefix=/usr/local
```
Per cross-compilazione ARM64: `./build-linux.sh --release --target=aarch64-unknown-linux-gnu`.

### Windows (Visual Studio 2022 / MSVC)
Aprire **`client/windows/AcgErpClient.sln`** in **Visual Studio 2022** (`Release | x64` o `Release | ARM64`), oppure da *Developer Command Prompt for VS 2022*:
```bat
cd client\windows
build-windows.bat build Release x64
```

### Apple macOS (Xcode / Universal Binary)
Aprire **`client/apple/AcgErpClient.xcodeproj`** in **Xcode** oppure generare il pacchetto Universal Binary (`arm64` + `x86_64`):
```sh
cd client/apple
./build-macos.sh --release --universal
```

---

## Server Rust + MariaDB + Cifratura GPG (`./rust-server/`)

### Compilazione ed Esecuzione Locale Nativa (Consigliata / Senza Docker)
```sh
cd rust-server
cp .env.example .env
# Applicare su MariaDB le migrazioni crates/server/migrations/001_init_mariadb.sql e 002_quantum_ready_sha512.sql
./configure --prefix=/usr/local --release
make build
make test
make run
```
Oppure dalla root del repository: `make server-rust` / `make run-rust-server`.

### Esecuzione Opzionale via Docker
```sh
cd rust-server/deploy
docker compose up -d --build
```

---

## Funzionalità Principali & Tasti Funzione `F1`–`F12`

| Opzione / Comando | Tasto Funzione | Modulo |
|---|---|---|
| `HELP` | `F1` | Guida interattiva tasti funzione e comandi rapidi |
| `13` / `WRKLOG` | `F2` | Log Applicativo (`APP`) & Amministratori (`SYS_ADMIN`) con catena `SHA3-512` |
| `0` / `GO MAIN` | `F3` | Menu Principale (o Prima Nota da Menu) |
| `14` / `WRKMAIL` | `F4` | Comunicazioni Email SMTP (Plain/STARTTLS/SSL) e OAuth2 (`Microsoft 365`, `Google`, Custom) |
| `REFRESH` | `F5` | Sincronizzazione archivi dal server |
| `2` / `6` | `F6` | Nuovo inserimento contestuale (Scrittura / Articolo / Soggetto) |
| `15` / `WRKREST` | `F7` | Integrazione REST API Esterna Prezzi & Codici Articoli/OEM (`GET/POST/PUT /api/external/v1/*`) |
| `BARCODE` | `F8` | Lettore Barcode ottico / HID (Carico, Scarico, Ricerca istantanea) |
| `16` / `SIMAUTO` | `F9` | Simulazione azienda *Autoricambi Italia* con codici OEM e compatibilità veicoli |
| `17` / `NIS2` / `GDPR` / `PQC` | `F10` | Console Conformità NIS2, GDPR & Crittografia Quantum-Ready |
| `11` / `WRKCFG` | `F11` | Motore Personalizzazione Ditta (P.IVA, Ragione Sociale, Banche multiple, Terminale, PDF) |
| `9` / `WRKSDI` | `F12` | Indietro (o Fatture SDI / Reverse Charge / PDF da Menu) |

---

## Crittografia Quantum-Ready

- **Scambio Chiavi Ibrido (NIST FIPS 203)**: `ML-KEM-768` + `X25519` combinati via HKDF-SHA3-512 a protezione del key-wrapping locale (`PQC1:`).
- **Firme Digitali Post-Quantistiche (NIST FIPS 204)**: `ML-DSA-65` con test live su `/api/crypto/pqc-self-test`.
- **Cifratura Simmetrica & Digest (Grover 256-bit safe)**: `AES-256-GCM` per segreti SMTP/OAuth2/API, `SHA3-512` / `HMAC-SHA3-512` per audit log, token Bearer e hash API key; `HMAC-SHA512` (`CHAR(128)`) e OpenPGP `AES256/SHA512` su server Rust/MariaDB.
- **Derivazione Password**: `scrypt` con parametro di costo `N=32768, r=8, p=1`.

---

## Conformità NIS2 & GDPR (Reg. UE 2016/679)

- **Direttiva NIS2 (UE 2022/2555 & D.Lgs. 138/2024)**: controllo continuo su 8 domini Art. 21 (accessi, audit log concatenato `SHA3-512`, crittografia PQC, continuità operativa con snapshot esportabile, sicurezza supply chain REST/SSRF) e prontezza segnalazioni CSIRT Art. 23 (`24h`/`72h`).
- **GDPR**: Registro Trattamenti ex **Art. 30**, Data Portability JSON (**Art. 15/20**), Pseudonimizzazione deterministica SHA3-512 (**Art. 17**) rispettando la conservazione fiscale obbligatoria di 10 anni (**Art. 2220 C.C.**), Data Retention sweep (**Art. 5**) e Registro Data Breach (**Art. 33/34**).

---

## Release Multipiattaforma GitHub & Build Locale

Per generare immediatamente i pacchetti di release locali verificabili (`release-artifacts/v2.0.0/`):
```sh
sh ./scripts/build-release.sh 2.0.0
(cd release-artifacts/v2.0.0 && sha256sum -c SHA256SUMS.txt && sha512sum -c SHA512SUMS.txt)
```
Vengono prodotti:
- **`acg-erp-server-v2.0.0-web-node.tar.gz`**: bundle completo server Node.js/Express + UI compilata + `Dockerfile` / `docker-compose.yml` + configurazioni esempio.
- **`acg-erp-native-sources-v2.0.0.tar.gz`**: pacchetto sorgenti pronti alla compilazione per Client PDL (`./client/`) e Server Rust (`./rust-server/`), oltre ai binari nativi se Cargo è installato sull'host.
- **`RELEASE_NOTES.md`**, **`SHA256SUMS.txt`** e **`SHA512SUMS.txt`**.

Creando un tag semantico `git tag v2.0.0 && git push origin v2.0.0`, il workflow `.github/workflows/release.yml` compila e pubblica automaticamente su GitHub Releases (con note estratte da `CHANGELOG.md` e `SHA256SUMS.txt` / `SHA512SUMS.txt`):
- **Linux**: `x86_64` e `aarch64` (`acg-pdl` + `acg-server` `.tar.gz`)
- **Windows**: `x64` e `ARM64` (`acg-pdl.exe` `.zip`)
- **macOS**: Universal Binary `arm64 + x86_64` (`acg-pdl` `.tar.gz`)
- **Server Web / Node.js**: bundle produzione `.tar.gz` + immagine Docker multi-arch su `ghcr.io`

---

## Convenzioni Commit in Italiano, Licenza e Sicurezza

- **Tutti i messaggi di commit devono essere scritti in italiano** (es. `feat(sdi): ...`, `sicurezza(server): ...`, `build(locale): ...`). Eseguendo `./configure` vengono attivati automaticamente il template `.gitmessage` e l'hook `.githooks/commit-msg`. Consultare **[CONTRIBUTING.md](./CONTRIBUTING.md)**.
- Distribuito con licenza open source **[Apache License 2.0](./LICENSE)**.
- La partecipazione alla community è regolata dal **[Codice di Condotta](./CODE_OF_CONDUCT.md)**.
- Le segnalazioni di sicurezza devono seguire la procedura riservata descritta in **[SECURITY.md](./SECURITY.md)** (senza aprire issue pubbliche).
