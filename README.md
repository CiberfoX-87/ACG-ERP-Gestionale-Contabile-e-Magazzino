# ACG ERP — Applicazione Monolitica Fortran 2018 su Socket IPC (Client / Server)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Version: 3.1.0](https://img.shields.io/badge/Release-3.1.0-emerald.svg)](./CHANGELOG.md)
[![Fortran 2018 Monolith](https://img.shields.io/badge/Architecture-Monolithic%20Fortran%202018%20Socket%20IPC-purple.svg)](#architettura-monolitica-su-socket)
[![Zero External Runtime Libs](https://img.shields.io/badge/Runtime%20Libs-Zero%20External%20Dependencies-teal.svg)](#runtime-web-zero-dipendenze-esterne)
[![NIS2 & GDPR](https://img.shields.io/badge/Compliance-NIS2%20%26%20GDPR-cyan.svg)](#sicurezza-e-crittografia-a-riposo)

Sistema gestionale aziendale open source distribuito in **doppia architettura a zero librerie esterne**:

1. **Monolite Fortran 2018 su Socket IPC nativi** (`fortran/`, `gfortran` + shim C11 `iso_c_binding`): eseguibili `acg-server` e `acg-pdl` su `unix://` / `tcp://`, senza alcun webserver HTTP.
2. **Runtime TypeScript / Node.js auto-contenuto** (`server.ts`, `src/App.tsx`, `acg-erp.test.ts`): tutti i 25 moduli TypeScript separati e le 12 librerie runtime di terze parti sono stati eliminati e integrati nativamente con moduli standard Node.js (`node:http`, `node:net`, `node:tls`, `node:crypto`) e motore binario `%PDF-1.4` puro in TypeScript.

> **Composizione attuale del repository**: la cartella `fortran/` contiene esclusivamente Fortran 2018 e C11 (`4.110` righe `.f90` + `687` righe `.c`, pari al **14,6%** del repository totale), mentre il layer web di anteprima Node/React (`server.ts`, `acg-erp.test.ts`, `vite.config.ts`, `src/`) rappresenta il **84,8%** (`27.940` righe `.ts`/`.tsx`).

---

## Architettura Monolitica su Socket

```text
+------------------------------------+        Socket IPC Binario         +---------------------------------------+
|   Client Monolitico PDL Fortran    |     [u32 len BE][Payload RPC]     |    Server Monolitico Fortran 2018     |
|   `./fortran/bin/acg-pdl`          | <===============================> |    `./fortran/bin/acg-server`         |
|  (Menu Gerarchici max 4 voci,      |   unix:///tmp/acg-erp.sock        |  - Persistenza Monolitica Atomica     |
|   F1-F12, TUI ANSI 5250)           |   oppure tcp://127.0.0.1:9443     |    (`0600` sigillo HMAC-SHA512)       |
+------------------------------------+                                   |  - Audit APP/SYS_ADMIN SHA-512        |
                                                                         |  - FatturaPA XML, DDT & PDF nativi    |
                                                                         +---------------------------------------+
```

## Runtime Web Zero-Dipendenze Esterne

Nella release **3.1.0** l'intera superficie applicativa Node.js/React è stata consolidata in file unici senza dipendenze runtime esterne:

- **`/server.ts`** — server unico basato su `node:http` nativo, loader `.env` integrato, client `SmtpClient` nativo (`node:net`/`node:tls` con dot-stuffing RFC 5321), crittografia nativa `node:crypto` (**`X25519`** + **`Ed25519`** + **`HKDF-SHA512`** + **`AES-256-GCM`** + **`SHA3-512`**), database atomico `ErpDatabase`, audit `APP`/`SYS_ADMIN`, connettori REST con filtro indirizzi privati/IPv6, conformità GDPR e report NIS2.
- **`/src/App.tsx`** — core frontend auto-contenuto (tipi, dati iniziali e scenario *Autoricambi Italia*, motori contabili/IVA/CMP/CSV/barcode, albero menu a 4 voci, generatore binario `%PDF-1.4` `SimplePdfWriter` multi-pagina) con schermate in `src/screens/` e componenti UI in `src/components/`.
- **`/acg-erp.test.ts`** — suite unificata di 21 test automatici (dominio fiscale, Partita Doppia, PDF binario `%PDF-1.4`, vault crittografico, brute-force lockout, tamper audit, SMTP nativo, router HTTP, filtri indirizzi privati/IPv6, GDPR e NIS2).
- **`/package.json`** — rimosse `express`, `dotenv`, `nodemailer`, `@noble/post-quantum`, `jspdf`, `jspdf-autotable`, `@google/genai`, `dompurify`, `lucide-react`, `motion`, `@types/express` e `@types/nodemailer` (restano solo React e la toolchain di build Vite/TypeScript/Tailwind/esbuild/tsx).

### Struttura del Repository
```text
.
├── server.ts                  # Server HTTP nativo auto-contenuto (zero librerie runtime esterne)
├── src/App.tsx                # Core frontend + motore binario %PDF-1.4 auto-contenuto
├── src/screens/ & components/ # Schermate e componenti terminale 5250 React
├── acg-erp.test.ts            # Suite unificata di test unitari e sicurezza (21 test)
├── configure                  # Configuratore locale root (gfortran + gcc + hook commit IT)
├── Makefile                   # Compilazione ed esecuzione locale prioritaria senza Docker
├── fortran/                   # Sorgenti completi del monolite in Fortran 2018
│   ├── Makefile & fpm.toml    # Compilazione nativa e supporto Fortran Package Manager
│   ├── common/                # Moduli condivisi Fortran + shim C11 Socket IPC & FIPS SHA-512
│   │   ├── acg_socket_shim.c  # Unix/TCP Socket, framing anti-DoS 2 MiB, HMAC-SHA512, ct_eq, 0600
│   │   ├── acg_kinds.f90      # Costanti di sicurezza, limiti e helper stringa
│   │   ├── acg_models.f90     # Tipi contabili CEE, magazzino, banche, audit, mail, REST, NIS2
│   │   ├── acg_compliance.f90 # Luhn P.IVA, Cod. Fiscale, SDI, GS1 EAN-13, CSV & filtri URL
│   │   ├── acg_crypto.f90     # Binding iso_c_binding verso SHA-512 / HMAC-SHA512 / 0600
│   │   ├── acg_engine.f90     # Partita Doppia, Bilancio CEE, IVA, CMP OIC 13, CSV 300MB, Ricambi
│   │   ├── acg_sdi_ddt_pdf.f90# Generazione nativa FatturaPA XML, DDT e PDF
│   │   ├── acg_seed.f90       # Seed Officine Meccaniche Rossi S.r.l.
│   │   └── acg_protocol.f90   # Validatore unix:///tcp:// e framing RPC binario
│   ├── server/                # Server monolitico `acg-server` (audit, vault, config, handler)
│   ├── client/                # Client terminale PDL `acg-pdl` (menu_tree max 4 voci, tui, main)
│   └── tests/                 # Suite test Fortran (`acg_test_suite.f90`) e C11 (`acg_shim_test.c`)
├── client/                    # Script di build specifici per piattaforma: linux/, windows/, apple/
├── Dockerfile.fortran         # Immagine Docker opzionale multi-stage per acg-server Fortran
├── releaser.sh                # Releaser automatico (audit, ASan/UBSan, test, archivi, checksum, tag)
├── RELEASE.md                 # Guida al rilascio e verifica integrità SHA256/SHA512
├── scripts/build-release.sh   # Impacchettatore release locale + checksum SHA256/SHA512
└── .github/workflows/         # CI/Release multipiattaforma (Fortran + Node/Bun + Docker opzionale)
```

---

## Requisiti di Sistema

- **Monolite Fortran — Linux**: `gfortran`, `gcc`, `make` (`sudo apt install gfortran gcc make`).
- **Monolite Fortran — Windows**: MSYS2 / UCRT64 (`pacman -S mingw-w64-ucrt-x86_64-gcc-fortran mingw-w64-ucrt-x86_64-gcc make`) oppure script `client\windows\build-windows.bat`.
- **Monolite Fortran — Apple macOS**: `brew install gcc` e Xcode Command Line Tools (`client/apple/build-macos.sh`).
- **Runtime Web Locale**: Node.js `>= 22` o Bun (`bun install --frozen-lockfile && npm test && npm run build:all`).

---

## Compilazione ed Esecuzione Locale (Senza Docker)

```sh
# 1. Monolite Fortran 2018
./configure --prefix=/usr/local --release
make build-local
make test

# 2. Runtime Web/Node zero-dipendenze
bun install --frozen-lockfile
npm test
npm run build:all
```

Esecuzione del monolite Fortran in locale:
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

- **Principale (`ACG000M`)**: `1. Contabilità, Bilancio e Scadenze...` · `2. Magazzino, Partner e Fatture SDI...` · `3. Integrazioni, Email e Import CSV...` · `4. Sistema, Sicurezza NIS2/GDPR e Archivi...`
- **Sottomenu Contabilità (`ACG010M`)**: `1. Prima Nota & Scritture...` (`ACG011M`) · `2. Piano dei Conti` · `3. Bilancio CEE e IVA` · `4. Scadenzario`
- **Sottomenu Magazzino & SDI (`MAG020M`)**: `1. Giacenze CMP, Barcode & Ricambi...` (`MAG021M`) · `2. Partner SDI` · `3. Fatture SDI` · `4. DDT`
- **Sottomenu Integrazioni (`INT030M`)**: `1. Import CSV Streaming (300 MB)` · `2. Email SMTP / OAuth2` · `3. REST API SKU`
- **Sottomenu Sistema (`SYS040M`)**: `1. Log Audit APP/SYS_ADMIN` · `2. NIS2/GDPR/PQC` · `3. Ditta, Sistema e Banche` · `4. Manutenzione Archivi...` (`SYS041M`)

Tasti funzione sempre attivi: `F1` Guida, `F2` Log Audit, `F3` Menu Principale/Prima Nota, `F4` Email SMTP/OAuth2, `F5` Aggiorna, `F6` Nuova Scrittura, `F7` REST API SKU, `F8` Barcode/Magazzino, `F9` Simulazione Autoricambi, `F10` NIS2/GDPR/PQC, `F11` Personalizza/Bilancio CEE, `F12` Fatture SDI / Indietro.

---

## Sicurezza e Crittografia a Riposo

- **Zero librerie runtime di terze parti**: superficie di attacco supply-chain ridotta al minimo; `bun audit` riporta zero vulnerabilità note sui 141 pacchetti di toolchain verificati.
- **Zero superficie HTTP nel monolite Fortran**: `acg-server` e `acg-pdl` comunicano esclusivamente su Socket Unix (`0660`) o TCP con framing `[u32 BE][payload]` limitato a `2 MiB`, timeout `30s` e tetto di `256` connessioni simultanee (`CPF8016`).
- **Protezione percorsi & indirizzi nel server Node.js (`server.ts`)**: decodifica iterativa (fino a 3 passaggi) e verifica dei percorsi prima della normalizzazione URL (blocco HTTP `403 CPF9109` su file interni, `releaser.sh`, `RELEASE.md`, `Dockerfile.fortran` e sequenze singola/doppia codifica `/%2e%2e/` e `/%252e%252e/`; HTTP `400 CPF9110` su percent-encoding malformato), limite body JSON `2 MiB` (HTTP `413 CPF8010`), stripping delle parentesi quadre su indirizzi IPv6 per il filtro di indirizzi locali/privati/metadata sui connettori REST ed endpoint OAuth2, dot-stuffing SMTP in singolo passaggio CRLF.
- **Verifiche Difensive Memoria & Codice**: `acg_socket_shim.c` verificato senza anomalie con `gcc -O1 -g -std=c11 -Wall -Wextra -Werror -fsanitize=address,undefined` (ASan/UBSan), `5/5` test IPC/SHA-512 C11 superati, `21/21` test `acg-erp.test.ts` superati, `0` vulnerabilità note da `bun audit` (`141` pacchetti).
- **Fail-Closed & Tempo Costante**: `ACG_PDL_TOKEN` obbligatorio (>= 16 caratteri), confronto token/password a tempo costante (`acg_ct_eq` / `crypto.timingSafeEqual`), blocco brute-force `CPF9108` dopo 5 errori, header di sicurezza HTTP (`nosniff`, `no-referrer`, `SAMEORIGIN`, `no-store` su `/api/*`) e controllo privilegi amministrativi su `RESET_SYSTEM`, `POST /api/system/reset` e log `SYS_ADMIN`.
- **Integrità e Crittografia**: FIPS 180-4 **SHA-512** / **HMAC-SHA512** sul monolite Fortran; **`X25519` (RFC 7748) + `Ed25519` (RFC 8032) + `HKDF-SHA512` + `AES-256-GCM` + `SHA3-512`** nativi Node.js sul vault atomico `0600` e sulla catena log audit `APP` / `SYS_ADMIN`.
- **Conformità GDPR & NIS2**: error code `CPF9504` (HTTP `400`) sui parametri non validi, esportazione portabilità Art. 15/20 protetta da ruolo admin, pseudonimizzazione Art. 17 con salvaguardia decennale Art. 2220 C.C. e matrice 10 controlli NIS2 Art. 21/23.

---

## Release & Uso Opzionale con Docker

```sh
# Dry-run completo releaser (audit, test, ASan/UBSan, archivi, checksum)
sh ./releaser.sh 3.1.0 --dry-run

# Build Docker opzionale
make docker-build
```

## Licenza & Governance

Rilasciato sotto licenza **[Apache License 2.0](./LICENSE)**. Consultare [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md), [`CONTRIBUTING.md`](./CONTRIBUTING.md), [`SECURITY.md`](./SECURITY.md) e [`RELEASE.md`](./RELEASE.md).
