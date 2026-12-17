# ACG ERP — Applicazione Monolitica Fortran 2018 su Socket IPC (Client / Server)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Fortran 2018 Monolith](https://img.shields.io/badge/Architecture-Monolithic%20Fortran%202018%20Socket%20IPC-purple.svg)](#architettura-monolitica-su-socket)
[![Post-Quantum Ready](https://img.shields.io/badge/Crypto-SHA512%20%2B%20HMAC--SHA512%20%2B%20OpenPGP-green.svg)](#sicurezza-e-crittografia-a-riposo)
[![NIS2 & GDPR](https://img.shields.io/badge/Compliance-NIS2%20%26%20GDPR-cyan.svg)](#sicurezza-e-crittografia-a-riposo)

Sistema gestionale aziendale open source scritto interamente in **Fortran 2018** (`gfortran` + shim C11 `iso_c_binding`) come **soluzione monolitica Client / Server basata su Socket IPC nativi** (`unix://` e `tcp://`), **senza alcun webserver HTTP**.

Sia il server (`acg-server`) sia il client terminale PDL (`acg-pdl`) vengono compilati localmente come eseguibili monolitici autonomi, con interfaccia 5250 a fosfori verdi organizzata con un **massimo di 4 voci selezionabili per schermata**.

---

## Architettura Monolitica su Socket

```text
+------------------------------------+        Socket IPC Binario         +---------------------------------------+
|   Client Monolitico PDL Fortran    |     [u32 len BE][Payload RPC]     |    Server Monolitico Fortran 2018     |
|   `./fortran/bin/acg-pdl`          | <===============================> |    `./fortran/bin/acg-server`         |
|  (Menu Gerarchici max 4 voci,      |   unix:///tmp/acg-erp.sock        |  - Persistenza Monolitica Atomica     |
|   F1-F12, TUI ANSI 5250)           |   oppure tcp://127.0.0.1:9443     |    (`0600` sigillo HMAC-SHA512)       |
+------------------------------------+                                   |  - Audit APP/SYS_ADMIN SHA-512        |
                                                                         +---------------------------------------+
```

### Struttura del Repository
```text
.
├── configure                  # Configuratore locale root (gfortran + gcc + hook commit IT)
├── Makefile                   # Compilazione ed esecuzione locale prioritaria senza Docker
├── fortran/                   # Sorgenti completi dell'intero progetto in Fortran 2018
│   ├── Makefile & fpm.toml    # Compilazione nativa e supporto Fortran Package Manager
│   ├── common/                # Moduli condivisi Fortran + shim C11 Socket IPC & FIPS SHA-512
│   │   ├── acg_socket_shim.c  # Unix/TCP Socket, framing anti-DoS 2 MiB, HMAC-SHA512, ct_eq, 0600
│   │   ├── acg_kinds.f90      # Costanti di sicurezza, limiti e helper stringa
│   │   ├── acg_models.f90     # Tipi contabili CEE, magazzino, banche, audit, mail, REST, NIS2
│   │   ├── acg_compliance.f90 # Luhn P.IVA, Cod. Fiscale, SDI, GS1 EAN-13, CSV & Anti-SSRF
│   │   ├── acg_crypto.f90     # Binding iso_c_binding verso SHA-512 / HMAC-SHA512 / 0600
│   │   ├── acg_engine.f90     # Partita Doppia, Bilancio CEE, IVA, CMP OIC 13, CSV 300MB, Ricambi
│   │   ├── acg_seed.f90       # Seed Officine Meccaniche Rossi S.r.l.
│   │   └── acg_protocol.f90   # Validatore unix:///tcp:// e framing RPC binario
│   ├── server/                # Server monolitico `acg-server` (audit, vault, config, handler)
│   ├── client/                # Client terminale PDL `acg-pdl` (menu_tree max 4 voci, tui, main)
│   └── tests/                 # Suite test Fortran (`acg_test_suite.f90`) e C11 (`acg_shim_test.c`)
├── client/                    # Script di build specifici per piattaforma: linux/, windows/, apple/
├── Dockerfile.fortran         # Immagine Docker opzionale multi-stage per acg-server Fortran
├── scripts/build-release.sh   # Impacchettatore release locale + checksum SHA256/SHA512
└── .github/workflows/         # CI/Release multipiattaforma Fortran (Linux, Windows, macOS)
```

---

## Requisiti di Sistema

- **Linux**: `gfortran`, `gcc`, `make` (`sudo apt install gfortran gcc make`).
- **Windows**: MSYS2 / MinGW-w64 (`pacman -S mingw-w64-x86_64-gcc-fortran mingw-w64-x86_64-gcc make`) oppure script `client\windows\build-windows.bat`.
- **Apple macOS**: `brew install gcc` e Xcode Command Line Tools (`client/apple/build-macos.sh`).

---

## Compilazione ed Esecuzione Locale (Senza Docker)

```sh
./configure --prefix=/usr/local --release
make build-local
make test
```

Esecuzione in locale:
```sh
# Terminale 1 — Server Monolitico Fortran
cp fortran/server/acg-server.conf.example fortran/server/acg-server.conf
# Impostare ACG_PDL_TOKEN (>= 16 car.), ACG_ADMIN_PASSWORD e ACG_HMAC_KEY (>= 32 byte)
./fortran/bin/acg-server

# Terminale 2 — Client Terminale PDL Fortran
./fortran/bin/acg-pdl --socket=unix:///tmp/acg-erp.sock --token="IL_TUO_TOKEN"
```

---

## Struttura Menu Gerarchica (Massimo 4 Voci a Video)

- **Principale (`ACG000M`)**: `1. Contabilità...` · `2. Magazzino, Partner e SDI...` · `3. Integrazioni, Email & CSV...` · `4. Sistema, NIS2/GDPR e Archivi...`
- **Sottomenu Contabilità (`ACG010M`)**: `1. Prima Nota & Scritture...` (`ACG011M`) · `2. Piano dei Conti` · `3. Bilancio CEE e IVA` · `4. Scadenzario`
- **Sottomenu Magazzino & SDI (`MAG020M`)**: `1. Giacenze CMP, Barcode & Ricambi...` (`MAG021M`) · `2. Partner SDI` · `3. Fatture SDI` · `4. DDT`
- **Sottomenu Integrazioni (`INT030M`)**: `1. Import CSV Streaming (300 MB)` · `2. Email SMTP / OAuth2` · `3. REST API SKU`
- **Sottomenu Sistema (`SYS040M`)**: `1. Log Audit APP/SYS_ADMIN` · `2. NIS2/GDPR/PQC` · `3. Ditta, Sistema e Banche` · `4. Manutenzione Archivi...` (`SYS041M`)

Tasti funzione sempre attivi: `F1` Guida, `F2` Log Audit, `F3` Menu Principale, `F5` Aggiorna, `F8` Magazzino, `F9` Simulazione Autoricambi, `F10` NIS2/GDPR, `F11` Bilancio CEE, `F12` Sottomenu Precedente.

---

## Sicurezza e Crittografia a Riposo

- **Zero superficie HTTP nel monolite**: server e client Fortran comunicano esclusivamente su Socket Unix (`0660`) o TCP con framing `[u32 BE][payload]` limitato a `2 MiB`, timeout `30s` e tetto massimo di `256` connessioni simultanee (`CPF8016`).
- **Fail-Closed & Tempo Costante**: `ACG_PDL_TOKEN` obbligatorio (>= 16 caratteri), confronto token/password a tempo costante (`acg_ct_eq`), blocco brute-force `CPF9108` dopo 5 errori e controllo privilegi amministrativi su `RESET_SYSTEM`, `SET_SYSTEM_NAME` e `SHUTDOWN`.
- **Integrità e Margini Post-Quantistici**: FIPS 180-4 **SHA-512** e **HMAC-SHA512** per catena log audit `APP` / `SYS_ADMIN`, blind index P.IVA e sigillo del vault atomico `0600`.
- **Validazione Input & Anti-SSRF**: rifiuto schemi `http://`/`https://` sul socket, protezione path traversal (`..`), sanitizzazione celle CSV contro formula injection e blocco indirizzi locali/privati/metadata cloud nei connettori esterni.

---

## Uso Opzionale con Docker

```sh
make docker-build
```

## Licenza & Governance

Rilasciato sotto licenza **[Apache License 2.0](./LICENSE)**. Consultare [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md), [`CONTRIBUTING.md`](./CONTRIBUTING.md) e [`SECURITY.md`](./SECURITY.md).
