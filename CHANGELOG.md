# Changelog

Tutte le modifiche rilevanti del progetto **ACG ERP** sono documentate in questo file secondo lo standard [Keep a Changelog](https://keepachangelog.com/it/1.1.0/).

---

## [2.0.0] - 2026-12-16

### Aggiunto
- **Crittografia Quantum-Ready (NIST FIPS 203 / FIPS 204)**:
  - Introdotto modulo `server/quantumCrypto.ts` (`@noble/post-quantum`) con scambio chiavi ibrido **ML-KEM-768 + X25519** + cifratura autenticata **AES-256-GCM** e firme digitali post-quantistiche **ML-DSA-65**.
  - Vault locale `data/acg-pqc-vault.json` (permessi `0600`) con supporto a `CRYPTO_MASTER_KEY` esterna ed endpoint live `/api/crypto/status` e `/api/crypto/pqc-self-test`.
  - Migrazione hashing a **SHA3-512 / HMAC-SHA3-512** (margine di sicurezza post-quantistico 256-bit) su catena di audit, token sessione amministratore e API key esterne.
  - Rafforzamento derivazione password `scrypt` (`N=32768, r=8, p=1`) con retrocompatibilità sugli hash di configurazione esistenti.
  - Aggiornamento server Rust/MariaDB (`rust-server/`): blind index `HMAC-SHA512` (`migrations/002_quantum_ready_sha512.sql` con colonne `CHAR(128)`) e OpenPGP `--cipher-algo AES256 --digest-algo SHA512`.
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
- **Release Multipiattaforma GitHub & Governance Open Source**:
  - Workflow GitHub Actions `.github/workflows/ci.yml` e `.github/workflows/release.yml` (Linux `x86_64` & `aarch64`, Windows `x64` & `ARM64`, macOS Universal `arm64+x86_64`, bundle Node.js/Web, immagine Docker GHCR e `SHA256SUMS`/`SHA512SUMS` estratti dal changelog), più script locale `scripts/build-release.sh`.
  - Licenza Open Source **Apache License 2.0** (`/LICENSE`), `CODE_OF_CONDUCT.md` (Contributor Covenant v2.1), `SECURITY.md`, Issue Templates (`.github/ISSUE_TEMPLATE/`) e Pull Request Template.

### Modificato & Standardizzazione Codice
- **Compilazione ed esecuzione locale sempre disponibili (Docker strettamente opzionale)**: aggiunti script `build:server`, `build:all`, `start:local`, `test` in `package.json`, potenziati `./configure` e `./Makefile` (`build-local`, `server-node`, `run-dev`, `run-local`, `run-client`, `run-rust-server`, `install`), e introdotti `./rust-server/configure` e `./rust-server/Makefile` per compilare ed eseguire nativamente ogni componente senza dipendere da Docker.
- **Messaggi di commit e contributi in italiano**: introdotti `.gitmessage`, hook `.githooks/commit-msg` (attivato automaticamente da `./configure`), guida `CONTRIBUTING.md`, workflow CI/Release e template Pull Request completamente in italiano.
- **Commenti sorgente integralmente in italiano**: riscritti in italiano tutti i commenti, blocchi JSDoc/rustdoc e annotazioni tecniche su tutto il repository (`server.ts`, `server/`, `src/`, `client/`, `rust-server/`, `scripts/`, `Makefile`, `configure`, `Dockerfile`, `.github/`).
- **Pacchetto release locale e CI v2.0.0 (`scripts/build-release.sh`)**: generazione di `acg-erp-server-v2.0.0-web-node.tar.gz`, archivio sorgenti nativi multipiattaforma `acg-erp-native-sources-v2.0.0.tar.gz`, `RELEASE_NOTES.md` estratto dal changelog e manifest `SHA256SUMS.txt` / `SHA512SUMS.txt`.

### Sicurezza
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
