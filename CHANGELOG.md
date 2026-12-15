# Changelog

Tutte le modifiche rilevanti del progetto **ACG ERP** sono documentate in questo file secondo lo standard [Keep a Changelog](https://keepachangelog.com/it/1.1.0/).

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
