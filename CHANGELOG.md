# Changelog

Tutte le modifiche rilevanti del progetto **ACG ERP** sono documentate in questo file secondo lo standard [Keep a Changelog](https://keepachangelog.com/it/1.1.0/).

---

## [3.1.0] - 2026-12-23

### Aggiunto & Consolidato
- **Eliminazione e Integrazione Totale dei File TypeScript Separati**:
  - Integrati tutti i 25 moduli TypeScript separati in soli **3 file auto-contenuti**: `/server.ts` (server HTTP nativo completo), `/src/App.tsx` (core frontend, dati, motori puri, albero menu e PDF binario) e `/acg-erp.test.ts` (suite unificata di 21 test automatici).
  - Rimossi i 25 file standalone e le directory vuote (`server/`, `src/types/`, `src/data/`, `src/hooks/`, `src/utils/`), mantenendo le schermate e i componenti in `src/screens/` e `src/components/`.
- **Modulo Nativo FatturaPA XML, DDT e PDF in Fortran 2018 (`fortran/common/acg_sdi_ddt_pdf.f90`)**:
  - Estesi `fortran/common/acg_kinds.f90`, `acg_models.f90`, `fortran/server/acg_server_handler.f90`, `fortran/tests/acg_test_suite.f90`, `fortran/Makefile` e `fortran/fpm.toml` per la generazione documentale nativa nel monolite Fortran.
- **Motore PDF Binario Puro (`SimplePdfWriter`) in `/src/App.tsx`**:
  - Generazione nativa di documenti `%PDF-1.4` multi-pagina con paginazione automatica per fatture di cortesia, DDT, prima nota, mastrini, bilancio CEE, liquidazione IVA e inventario senza alcuna libreria esterna.
- **Client `SmtpClient` e Router HTTP Nativi in `/server.ts`**:
  - Sostituito `nodemailer` con `SmtpClient` su `node:net`/`node:tls` (EHLO, STARTTLS/TLS, AUTH LOGIN, sanitizzazione header CRLF, dot-stuffing RFC 5321).
  - Sostituiti `express` e `dotenv` con router nativo `node:http` (`createAppRequestHandler`) e loader `.env` integrato.
- **Crittografia Nativa Node.js (`QuantumCryptoService`)**:
  - Sostituito `@noble/post-quantum` con primitive standard `node:crypto`: **`X25519` (RFC 7748)** + **`HKDF-SHA512`**, **`Ed25519` (RFC 8032)**, **`AES-256-GCM`** con AAD e **`SHA3-512` / `HMAC-SHA3-512`**, mantenendo il self-test interattivo nella schermata `SEC950R` (`F10`).

- **Releaser Automatico & Guida Rilascio (`releaser.sh`, `RELEASE.md`)**:
  - Aggiunti script eseguibile `releaser.sh` (controlli pre-release `bun audit`, `npm run lint`, `npm test`, `npm run build:all`, `test-shim`, `ASan/UBSan`, packaging, verifica `sha256sum`/`sha512sum` e tag Git annotato opzionale `--tag`/`--push`) e documentazione `RELEASE.md`.
- **Riparazione Completa CI Multipiattaforma Fortran 2018 & Docker**:
  - `fortran/common/acg_socket_shim.c`: spostato `#include <signal.h>` nella sezione comune (fix `sig_atomic_t` su Windows) e aggiunto `#define _WIN32_WINNT 0x0601` per Winsock2/`inet_ntop`.
  - `fortran/Makefile` e `client/windows/build-windows.bat`: caricato `../config.mk`, sostituiti i default `f77`/`cc` di GNU Make con `gfortran`/`gcc`, aggiunto linking statico Windows `-static -static-libgfortran -static-libgcc -Wl,--stack,16777216 -lws2_32` e migrato CI/Release Windows a **MSYS2 UCRT64**.
  - `fortran/client/acg_menu_tree.f90`: rimossa chiamata ricorsiva non dichiarata in `get_menu_node`.
  - `fortran/client/acg_client_main.f90`, `fortran/server/acg_server_main.f90`, `fortran/tests/acg_test_suite.f90`: allocati su heap (`allocatable`) `erp_state_t` (~4 MB) e `audit_logger_t` (~0,35 MB), risolvendo `-Werror=surprising` su Linux e `STATUS_STACK_OVERFLOW` (`0xC00000FD`) su Windows.
  - `fortran/server/acg_vault.f90` e `fortran/client/acg_pdl_config.f90`: rimossi i descrittori `/` dalle `write` interne su stringa scalare (fix runtime `End of file`).
  - `fortran/common/acg_seed.f90` e `fortran/tests/acg_test_suite.f90`: corrette le cifre di controllo dei 6 codici barcode GS1 EAN-13 di seed (`8012345000012` ecc.).
  - `Dockerfile`, `Makefile` e `package.json`/`bun.lock`: rimosso `COPY server ./server`, allineato `esbuild` a `^0.28.0` per risolvere il peer conflict con `vite@8`, aggiornato il target `test` in `Makefile` verso `acg-erp.test.ts` e aggiunti `fortran/bin/` e `fortran/build/` a `.gitignore`.

### Rimosso
- Rimosse da `package.json` e `bun.lock` tutte le **12 dipendenze runtime/type non-toolchain**: `express`, `dotenv`, `nodemailer`, `@noble/post-quantum`, `jspdf`, `jspdf-autotable`, `@google/genai`, `dompurify`, `lucide-react`, `motion`, `@types/express`, `@types/nodemailer`.

### Sicurezza
- **Controllo percorsi multi-passaggio pre-normalizzazione (`server.ts`)**: estrazione e decodifica iterativa (fino a 3 passaggi) del percorso grezzo prima di `new URL(...)`, bloccando con HTTP `403 CPF9109` sequenze codificate singole e doppie (`/%2e%2e/`, `/%252e%252e/`), `releaser.sh`, `RELEASE.md`, `Dockerfile.fortran` e file interni (`.env`, `server.ts`, `acg-erp.test.ts`, `package.json`, `fortran/`), e restituendo HTTP `400 CPF9110` per URL malformati (`/%zz`).
- **Normalizzazione IPv6 nei filtri indirizzi remoti (`server.ts`)**: rimozione sistematica delle parentesi quadre `[...]` da `URL.hostname` prima della verifica IP su `assertSafeExternalRestUrl` e `ExternalApiService.upsertConnector`, prevenendo bypass su indirizzi IPv6 mappati come `[::ffff:7f00:1]`.
- **Correzione dot-stuffing SMTP (`server.ts`)**: normalizzazione CRLF in singolo passaggio `.replace(/\r\n|\r|\n/g, '\r\n')` prima del prefisso `.` per evitare doppie interruzioni di riga.
- **Codice stato HTTP GDPR (`CPF9504`)**: restituzione coerente di HTTP `400` sulle richieste di pseudonimizzazione/portabilità non valide.
- **Verifiche di sicurezza & audit 3.1.0**: `bun audit` pulito (`0` vulnerabilità su `141` pacchetti), `21/21` test `acg-erp.test.ts` superati, `5/5` test C11 `acg-shim-test` superati **anche con `AddressSanitizer` e `UndefinedBehaviorSanitizer` (`-fsanitize=address,undefined`)**, scansione statica sink pulita, sonde HTTP live (`403` su file interni e traversal codificato, `400` su `%zz`, `401` su endpoint admin, `413 CPF8010` su payload `> 2 MiB`, nessun header `Access-Control-Allow-Origin` su origini esterne) e build `vite` + `esbuild` verdi.
- **Nota trasparente composizione codice**: i sorgenti nativi `fortran/` sono 100% Fortran 2018 + C11 (`4.110` righe `.f90` + `687` righe `.c`, 14,6% del repo); il runtime web/anteprima in `server.ts`, `acg-erp.test.ts`, `vite.config.ts` e `src/` costituisce il restante 84,8% (`27.940` righe `.ts`/`.tsx`).

---

## [3.0.0] - 2026-12-17

### Aggiunto
- **Ricostruzione Integrale del Progetto in Fortran 2018 Monolitico (`fortran/`)**:
  - **Libreria Condivisa `fortran/common/` (`acg_kinds`, `acg_models`, `acg_compliance`, `acg_crypto`, `acg_seed`, `acg_engine`, `acg_protocol`)**: modelli contabili CEE, Partita Doppia, Liquidazione IVA, Magazzino CMP OIC 13, scadenzario, validatori Partita IVA / Codice Fiscale / SDI / GS1 EAN-13, simulazione *Autoricambi Italia* e importatore CSV streaming fino a 300 MB con mappatura colonne.
  - **Shim Portabile C11 (`fortran/common/acg_socket_shim.c`)**: Socket IPC nativo POSIX Unix Domain (`0660`) & TCP/Winsock2 con framing binario `[u32 BE][payload]` (limite anti-DoS `2 MiB`, timeout `30s`), confronto token a tempo costante, scrittura atomica `0600` e implementazione FIPS 180-4 **SHA-512 / HMAC-SHA512**.
  - **Server Monolitico Fortran (`acg-server`, `fortran/server/`)**: sostituzione integrale di ogni server HTTP/Rust con eseguibile Fortran puro su Unix/TCP Socket, limite `256` connessioni simultanee, fail-closed `ACG_PDL_TOKEN`, blocco brute-force `CPF9108`, vault atomico sigillato `HMAC-SHA512`, pseudonimizzazione GDPR Art. 17 e doppio audit log `APP` / `SYS_ADMIN` concatenato SHA-512.
  - **Client Terminale PDL Fortran (`acg-pdl`, `fortran/client/`)**: terminale ANSI 5250 a fosfori verdi su Socket IPC nativo con menu gerarchico a **massimo 4 voci a video** (`ACG000M` → `ACG010M`/`ACG011M`/`MAG020M`/`MAG021M`/`INT030M`/`SYS040M`/`SYS041M`), breadcrumb `F12` e tasti funzione `F1–F12`.
  - **Suite Test Fortran + C11 (`fortran/tests/`) & Package Manifest (`fortran/fpm.toml`, `fortran/Makefile`)**: test automatici su dominio fiscale/contabile, menu max 4 voci, anti-SSRF, sanitizzazione CSV, NIST SHA-512/HMAC-SHA512, socket framing e controllo accessi admin.
  - **Build Multipiattaforma, CI & Docker Opzionale**: aggiornati `./configure`, `./Makefile`, `client/linux/`, `client/windows/`, `client/apple/`, `Dockerfile.fortran`, `.github/workflows/ci.yml`, `.github/workflows/release.yml` e `scripts/build-release.sh` per `gfortran` + `gcc` su Linux, Windows MinGW-w64 e macOS.

### Rimosso
- Rimossi i precedenti sorgenti Rust (`rust-server/` e `client/src/*.rs`) sostituiti integralmente dallo stack monolitico Fortran 2018 su Socket IPC.

---

## [2.0.0] - 2026-12-16

### Aggiunto
- **Architettura Monolitica Rust su Socket IPC Nativo (`rust-server/` & `client/` — Zero Webserver)**:
  - **Protocollo Socket Binario Condiviso (`crates/shared/src/protocol.rs`)**: framing deterministico `[u32 big-endian][JSON UTF-8]` con tetto anti-DoS/OOM (`MAX_SOCKET_FRAME_BYTES = 2 MiB`), timeout I/O `30s` e validazione stretta indirizzi `unix://` / `tcp://` (con rifiuto esplicito di schemi `http://` / `https://`).
  - **Server Monolitico Rust (`acg-server`)**: rimossi `axum`, `tower-http` e ogni rotta REST/HTTP; il binario ascolta nativamente su Unix Domain Socket (`unix:///tmp/acg-erp.sock`, permessi `0660`) o TCP Socket (`tcp://127.0.0.1:9443`) con verifica token PDL a tempo costante (`subtle::ConstantTimeEq`).
  - **Persistenza Monolitica Autonoma (`LocalMonolithRepository`)**: aggiunto backend su singolo file vault locale atomico (`0600`) cifrato GnuPG / sigillato `HMAC-SHA512` accanto al backend enterprise MariaDB (`sqlx`), rendendo `acg-server` eseguibile come monolite autonomo senza DB esterno.
  - **Client Terminale Monolitico PDL (`acg-pdl`)**: rimossi `reqwest` e `urlencoding`; connessione diretta tramite `std::net::TcpStream` e `std::os::unix::net::UnixStream`, configurazione `socket_addr` su `pdl-config.toml.example`, schermata Sign-On aggiornata e flag CLI `--socket`.
- **Crittografia Quantum-Ready & OpenPGP a Riposo**:
  - Aggiornamento server Rust (`rust-server/`): blind index `HMAC-SHA512` (`migrations/002_quantum_ready_sha512.sql` con colonne `CHAR(128)`), sigillo `HMAC-SHA512` sul vault monolitico e OpenPGP `--cipher-algo AES256 --digest-algo SHA512` (supporto PQC GnuPG 2.5+).
- **Conformità GDPR (Reg. UE 2016/679) — Modulo `server/gdprCompliance.ts`**:
  - Registro dei Trattamenti ex **Art. 30** e valutazione automatica a punteggio su 8 controlli tecnici e organizzativi.
  - Esercizio diritti interessato: pacchetto esportazione portabilità JSON (**Art. 15 / 20**) e pseudonimizzazione deterministica SHA3-512 (**Art. 17**) con salvaguardia dell'integrità contabile decennale ex **Art. 2220 C.C.**
  - Registro Data Breach (**Art. 33 / 34**) con tracciamento notifica Garante entro 72h e verifiche periodiche di Data Retention (**Art. 5**).
- **Conformità Direttiva NIS2 (UE 2022/2555 & D.Lgs. 138/2024) — Modulo `server/nis2Compliance.ts`**:
  - Valutazione continua dei controlli tecnici Art. 21 (controllo accessi, log tamper-evident, backup/BCP, crittografia PQC, supply chain REST) e prontezza allerta CSIRT Art. 23 (24h/72h).
- **Doppio Registro Log Applicativo & Amministratori di Sistema (`server/auditLogger.ts` — opzione `13` / `F2`)**:
  - Stream separati `APP` e `SYS_ADMIN` concatenati crittograficamente (`SHA3-512`), filtri per severità/testo, verifica integrità catena ed export JSON.
- **Comunicazioni Email SMTP & OAuth2 (`server/mailService.ts` — opzione `14` / `F4`)**:
  - Supporto `SMTP` (Plain, STARTTLS `587`, SSL/PEC `465`) e `XOAUTH2` (**Microsoft 365**, **Google Workspace**, Custom) con segreti cifrati a riposo (`PQC1:` AES-256-GCM) e test handshake.
- **Integrazione REST API Esterna Prezzi & SKU (`server/externalApi.ts` — opzione `15` / `F7`)**:
  - Endpoint inbound autenticati via chiavi con scope granulari (`items:read`, `prices:write`, `items:write`), connettori outbound pull con protezione anti-SSRF e sincronizzazione feed JSON.
- **Simulazione Azienda Autoricambi Italia (`src/data/autoPartsScenario.ts` — opzione `16` / `F9`)**:
  - Scenario completo *Autoricambi Italia & Logistica Ricambi S.r.l.* con codici OEM, produttore aftermarket e compatibilità veicoli in magazzino, workflow guidato REST + Barcode + DDT/SDI + Mail.
- **Supporto Completo Tasti Funzione `F1`–`F12`**:
  - Mappa completa e guida contestuale `F1` implementate sia nel terminale Web React sia nel client PDL nativo Rust (`client/src/app.rs`, `client/src/ui.rs`).
- **Docker Packaging per Server Node.js**:
  - Aggiunti `Dockerfile` multi-stage hardened (`node:22-alpine`, esecuzione con utente non-root `acg`, `HEALTHCHECK`, bundle `esbuild`), `.dockerignore`, `docker-compose.yml` e target `Makefile` (`docker-build`, `docker-up`, `docker-down`).
- **Menu Gerarchico a Massimo 4 Voci per Schermata (`src/utils/menuTree.ts`, `client/src/ui.rs`)**:
  - Riorganizzati tutti i menu di sistema sia sul terminale Web React (`ACG000M` → `ACG010M`, `ACG011M`, `MAG020M`, `MAG021M`, `INT030M`, `SYS040M`, `SYS041M`) sia sul client monolitico Rust PDL in sottomenu dedicati con un massimo di **4 voci selezionabili contemporaneamente a video**, navigazione breadcrumb `F12 = Sottomenu precedente`, selezione con frecce ↑/↓ + Invio e supporto ai comandi diretti (`WRKPNT`, `WRKMAG`, `GO CONTAB`, `GO MAIN`, ecc.).
- **Release Multipiattaforma GitHub & Governance Open Source**:
  - Workflow GitHub Actions `.github/workflows/ci.yml` e `.github/workflows/release.yml` (Linux `x86_64` & `aarch64`, Windows `x64` & `ARM64`, macOS Universal `arm64+x86_64`, bundle Node.js/Web, immagine Docker GHCR e `SHA256SUMS`/`SHA512SUMS` estratti dal changelog), più script locale `scripts/build-release.sh`.
  - Licenza Open Source **Apache License 2.0** (`/LICENSE`), `CODE_OF_CONDUCT.md` (Contributor Covenant v2.1), `SECURITY.md`, Issue Templates (`.github/ISSUE_TEMPLATE/`) e Pull Request Template.

### Modificato & Standardizzazione Codice
- **Riparazione Workflow CI Multipiattaforma (`.github/workflows/ci.yml`, `rust-server/`, `client/`)**:
  - Job `node-typescript-ci` aggiornato su `bun` con `bun.lock` (`bun install --frozen-lockfile`, `bun audit`, lint, test, build client e server).
  - Risolti errori `clippy --all-targets -D warnings`, import Unix-only protetti da `#[cfg(unix)]` per Windows (`socket_server.rs`, `repository.rs`), `use uuid::Uuid` nei test di `socket_server.rs`, decodifica scalare MariaDB (`CAST(... AS UNSIGNED)`) compatibile Rust/Windows e coerenza dei crate condivisi `rust-server/crates/shared` e `client/crates/shared`.
- **Compilazione ed esecuzione locale sempre disponibili (Docker strettamente opzionale)**: aggiunti script `build:server`, `build:all`, `start:local`, `test` in `package.json`, potenziati `./configure` e `./Makefile` (`build-local`, `server-node`, `run-dev`, `run-local`, `run-client`, `run-rust-server`, `install`), e introdotti `./rust-server/configure` e `./rust-server/Makefile` per compilare ed eseguire nativamente ogni componente senza dipendere da Docker.
- **Messaggi di commit e contributi in italiano**: introdotti `.gitmessage`, hook `.githooks/commit-msg` (attivato automaticamente da `./configure`), guida `CONTRIBUTING.md`, workflow CI/Release e template Pull Request completamente in italiano.
- **Commenti sorgente integralmente in italiano**: riscritti in italiano tutti i commenti, blocchi JSDoc/rustdoc e annotazioni tecniche su tutto il repository (`server.ts`, `server/`, `src/`, `client/`, `rust-server/`, `scripts/`, `Makefile`, `configure`, `Dockerfile`, `.github/`).
- **Pacchetto release locale e CI v2.0.0 (`scripts/build-release.sh`)**: generazione di `acg-erp-server-v2.0.0-web-node.tar.gz`, archivio sorgenti nativi multipiattaforma `acg-erp-native-sources-v2.0.0.tar.gz`, `RELEASE_NOTES.md` estratto dal changelog e manifest `SHA256SUMS.txt` / `SHA512SUMS.txt`.

### Sicurezza
- **Autenticazione obbligatoria reset database (`POST /api/system/reset`)**: richiesto token Bearer amministratore verificato in tempo costante con blocco `CPF9102` (HTTP `401`) e registrazione automatica nel registro `SYS_ADMIN` per ogni tentativo autorizzato o negato.
- **Audit IP autorevole e protetto (`server.ts`)**: sostituito il header falsificabile `X-Forwarded-For` con l'indirizzo socket reale (`req.socket.remoteAddress` / `req.ip`) sanitizzato dai caratteri di controllo.
- **Limite connessioni socket concorrenti (`rust-server/crates/server/src/socket_server.rs`)**: aggiunto semaforo asincrono con tetto `MAX_CONCURRENT_PDL_CONNECTIONS = 256` su ascoltatori TCP e Unix con risposta deterministica `CPF8016` in caso di saturazione.
- **Cifratura at-rest segreti Mail & Connettori REST**: password SMTP, `clientSecret`, `refreshToken` OAuth2 e `apiKey` dei connettori REST vengono cifrati con chiave derivata ibrida `ML-KEM-768 + X25519 + AES-256-GCM` e mai restituiti alle API pubbliche.
- **Hardening Anti-SSRF & Header Email**: blocco di host `localhost`, `.local`, `.internal`, IP privati/link-local (`169.254.169.254`, `10.x`, `172.16-31.x`, `192.168.x`, `::1`, `fc00::/7`) su connettori REST ed endpoint OAuth2, rifiuto redirect `3xx` e sanitizzazione `fromName` (`["\\<>]`) su `server/mailService.ts`.
- **Protezione Esportazione Portabilità GDPR & Blocco File Interni (`server.ts`)**: estesa l'autenticazione amministratore Bearer (con audit log `SYS_ADMIN`) su `GET /api/gdpr/subject/:partnerId/export` e bloccato l'accesso HTTP a tutti i file `/.env*` (inclusi `.env.example`, `.env.local`), `/release-artifacts`, `/dist-server`, `/Dockerfile`, `/docker-compose.yml`, `/.dockerignore`, `/LICENSE`, `/SECURITY.md`, `/CODE_OF_CONDUCT.md`, `/scripts` e `/.github` (HTTP `403`).
- **Prevenzione Prototype Pollution & Formula Injection CSV**: bloccate le chiavi prototipali (`__proto__`, `constructor`, `prototype`) in `csvEngine.ts` (oggetti `Object.create(null)`) e `externalApi.ts` (`Object.hasOwn`); aggiunta neutralizzazione automatica formule su `generateCsvContent` (`src/utils/accountingEngine.ts`).
- **Hardening Server Nativo Rust (`/rust-server/`)**: politica fail-closed su `ACG_PDL_TOKEN` (almeno 16 caratteri richiesti salvo esplicito `ACG_ALLOW_INSECURE_DEV=true`), guardia RAII `TempFileGuard` per la pulizia garantita dei file temporanei cifrati GnuPG e sanitizzazione dei messaggi d'errore interni verso i client.
- **Hardening Container & Healthcheck**: aggiunti `cap_drop: [ALL]`, `no-new-privileges:true` e `HEALTHCHECK` sia su `docker-compose.yml` Node.js sia su `rust-server/deploy/`.

---

## [1.7.0] - 2026-12-15

### Aggiunto
- **Cartella dedicata `/client/`**: estrazione completa del client terminale nativo PDL in Rust (`acg-pdl`) in un workspace autonomo e indipendente dal server.
- **Sistema di build `configure` + `Makefile`**: aggiunti `./configure`, `./Makefile`, `./client/configure` e `./client/Makefile` con supporto a `--prefix`, `--release`, `--debug`, `--target` e generazione automatica di `config.mk`.
- **Configurazioni di compilazione multipiattaforma**:
  - **Linux**: `client/linux/build-linux.sh`, `client/linux/install-linux.sh` e lanciatore `client/linux/acg-pdl.desktop`.
  - **Windows (Visual Studio 2022)**: soluzione `client/windows/AcgErpClient.sln`, progetto NMake `AcgErpClient.vcxproj`, filtri, proprietà MSBuild `AcgErpClient.props` e script `build-windows.bat` (`x64` e `ARM64`).
  - **Apple (Xcode / macOS)**: progetto `client/apple/AcgErpClient.xcodeproj`, schema condiviso `AcgErpClient.xcscheme`, `Config.xcconfig`, `Info.plist` e script Universal Binary `build-macos.sh` (`arm64` + `x86_64` con `lipo`).
- **Documentazione completa**: aggiunti `/README.md` (guida sviluppatore e configurazione) e `/CHANGELOG.md`.

### Modificato
- **Rimozione integrale riferimenti legacy**: sostituiti tutti i riferimenti residui ai vecchi nomi di sistema e terminale in frontend, backend Express, server Rust, client nativo e script di distribuzione con la nomenclatura unificata **ACG ERP** / **ACG ERP SERVER** / **PDL**.

### Sicurezza
- **Hardening path traversal su server statico (`server.ts`)**: normalizzazione decodificata dei percorsi URI e blocco esplicito delle directory e file interni (`/config`, `/data`, `/server`, `/client`, `/rust-server`, `/server.ts`, `/package.json`, `/Makefile`, `/configure`, `/.env`, `/.git`).
- **Protezione brute-force autenticazione admin (`server/adminAuth.ts`)**: introdotto blocco temporaneo `CPF9108` (HTTP `429`) dopo 5 tentativi falliti nell'arco di 60 secondi.
- **Limiti upload chunked CSV (`server.ts`)**: limitato il numero massimo di sessioni concorrenti (`MAX_PENDING_UPLOADS = 16`) e la dimensione massima dei singoli chunk.
- **Header di sicurezza HTTP**: aggiunti `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer` e `Cache-Control: no-store` sugli endpoint `/api/*`.
- **Hardening server Rust (`/rust-server/`)**: obbligatoria chiave HMAC >= 32 byte per blind index, `DefaultBodyLimit` esplicito su Axum, validazione rigorosa degli header `x-pdl-workstation` / `x-pdl-user` (`[A-Z0-9_-]{1,32}`) e rimozione del fallback placeholder nel `Dockerfile.server`.
- **Hardening client nativo PDL (`/client/`)**: validazione stretta URL server (`http://` / `https://`), salvataggio profilo locale con permessi atomici `0o600` su POSIX, clamping del timeout HTTP (`3..=120s`) e sanitizzazione sequenze ANSI sui testi ricevuti dal server.

---

## [1.6.0] - 2026-12-10

### Aggiunto
- **Password amministratore su file dedicato**: supporto a `config/admin.config.json` (con ricaricamento dinamico e supporto hash `scrypt`), template `config/admin.config.example.json` ed estensione `ADMIN_CONFIG_FILE`.

---

## [1.5.0] - 2026-12-05

### Aggiunto
- **Denominazione sistema personalizzabile**: modifica dinamica del nome sistema dall'area **Personalizzazione** protetta da password amministratore.
- **Banche d'appoggio multiple**: anagrafica banche aziendali (`IBAN`, `ABI`, `CAB`, `BIC/SWIFT`, conto predefinito per fatture e RB).
- **Importazione CSV fino a 300 MB e motore colonne**: upload chunked ad alta capacità con autodetect delimitatore e mappatura personalizzabile delle colonne per importazione anagrafiche e articoli di magazzino.

---

## [1.4.0] - 2026-11-28

### Aggiunto
- **Motore personalizzazione fiscale**: configurazione completa di Partita IVA, Ragione Sociale, Codice Fiscale, REA, capitale sociale e serie numerazione documenti.
- **Supporto lettori Barcode (HID)**: ricerca e carico/scarico rapido articoli di magazzino ed emissione righe DDT/fattura tramite lettore ottico o inserimento manuale EAN.

---

## [1.3.0] - 2026-11-20

### Aggiunto
- **Fatturazione elettronica SDI (FatturaPA v1.2.2)**: generazione anteprima XML, invio e stato notifiche SDI.
- **Gestione Reverse Charge**: trattamento automatico aliquote a inversione contabile (`N6.x`) con integrazione registro IVA e autofattura.
- **Stampe PDF complete**: fatture di cortesia, documenti di trasporto (DDT), prima nota, mastrini contabili e bilancio di verifica tramite motore `jspdf` / `jspdf-autotable`.

---

## [1.2.0] - 2026-11-12

### Aggiunto
- **Server nativo Rust (`/rust-server/`)**: servizio REST ad alte prestazioni su **Axum**, persistenza relazionale **MariaDB** con query parametrizzate (`sqlx`) e cifratura **GPG** a riposo per i campi sensibili.
- **Client terminale PDL**: schermate operative da postazione di lavoro per contabilità, anagrafiche e magazzino.

---

## [1.1.0] - 2026-11-05

### Aggiunto
- **Moduli operativi completi**: anagrafica clienti e fornitori, scadenzario partite aperte, prima nota partita doppia, mastrini di conto, bilancio di verifica, DDT e inventario di magazzino.

---

## [1.0.0] - 2026-10-28

### Aggiunto
- **Inizializzazione ACG ERP**: architettura Client/Server per contabilità generale e gestione magazzino in ambiente italiano con tastiera funzionale (`F1`–`F12`) e stato sessione per postazione.
