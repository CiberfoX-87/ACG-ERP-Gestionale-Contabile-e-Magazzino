# Politica di Sicurezza (Security Policy) — ACG ERP

## Versioni Supportate

| Versione | Stato Supporto | Architettura & Crittografia |
|---|---|---|
| `3.1.x` | Attivamente supportata | Monolite Fortran 2018 su Socket IPC (`SHA-512` / `HMAC-SHA512`) + Runtime Web/Node zero-dipendenze (`server.ts` nativo `node:http`/`node:net`/`node:crypto` `X25519` + `Ed25519` + `AES-256-GCM` + `SHA3-512`) |
| `3.0.x` | Aggiornare a `3.1.x` | Monolite Fortran 2018 su Socket IPC (`unix://` / `tcp://`) |
| `< 3.0` | Non supportata | Aggiornare a `3.1.x` |

## Segnalazione Vulnerabilità (Coordinated Disclosure)

**Non aprire issue pubbliche su GitHub per segnalare vulnerabilità di sicurezza.**

1. Usare la scheda **Security -> Report a vulnerability** (*GitHub Private Vulnerability Reporting*).
2. Descrivere i passaggi minimi di riproduzione, la componente interessata (`fortran/common/`, `fortran/server/`, `fortran/client/`, `server.ts`, `src/App.tsx`) e l'impatto stimato.

### Tempi di Risposta (NIS2 Art. 23 & GDPR Art. 33)
- **Entro 24 ore**: presa in carico e conferma ricezione.
- **Entro 72 ore**: valutazione impatto e notifica eventuale Data Breach.
- **Entro 14 giorni**: rilascio correzione o piano di mitigazione.

## Postura Crittografica e Sicurezza
- **Zero Librerie Runtime Esterne**: eliminate `express`, `dotenv`, `nodemailer`, `@noble/post-quantum`, `jspdf`, `jspdf-autotable`, `@google/genai`, `dompurify`, `lucide-react` e `motion`; `bun audit` non segnala vulnerabilità sui 141 pacchetti toolchain verificati.
- **Monolite Fortran senza Webserver**: `acg-server` e `acg-pdl` comunicano solo tramite Socket IPC binario (`[u32 BE][payload]`, massimo `2 MiB`, timeout I/O `30s`, tetto `256` connessioni concorrenti con risposta `CPF8016`).
- **Autenticazione Fail-Closed a Tempo Costante**: `ACG_PDL_TOKEN` (>= 16 caratteri) e password amministratore verificati a tempo costante (`acg_ct_eq` / `crypto.timingSafeEqual`), blocco brute-force `CPF9108` dopo 5 errori e controllo privilegi amministrativi su `RESET_SYSTEM`, `POST /api/system/reset` e log `SYS_ADMIN`.
- **Hardening HTTP & Rete (`server.ts`)**: decodifica iterativa (fino a 3 passaggi) e controllo percorsi grezzi e normalizzati prima di `new URL(...)` (HTTP `403 CPF9109` su file interni, `releaser.sh`, `RELEASE.md`, `Dockerfile.fortran` e sequenze `%2e%2e` / `%252e%252e`, HTTP `400 CPF9110` su `%zz`), limite body JSON `2 MiB` (HTTP `413 CPF8010`), stripping parentesi quadre su indirizzi IPv6 per bloccare destinazioni private/loopback/metadata nei connettori REST ed endpoint OAuth2, dot-stuffing SMTP in singolo passaggio CRLF e header `nosniff`, `no-referrer`, `SAMEORIGIN`, `no-store` su `/api/*`.
- **Sicurezza Memoria C11 & Fortran**: `fortran/common/acg_socket_shim.c` verificato senza errori né comportamenti indefiniti con `AddressSanitizer` e `UndefinedBehaviorSanitizer` (`-fsanitize=address,undefined`); strutture `erp_state_t` (~4 MB) e `audit_logger_t` allocate su heap (`allocatable`) per prevenire `STATUS_STACK_OVERFLOW` (`0xC00000FD`) su Windows.
- **Protezione Dati a Riposo**: vault salvato con scrittura atomica e permessi `0600`, sigillo `HMAC-SHA512` (Fortran) e `X25519 + Ed25519 + HKDF-SHA512 + AES-256-GCM` (Node.js), blind index P.IVA e catena log audit `APP` / `SYS_ADMIN` concatenata `SHA-512` / `SHA3-512`.
- **Controlli Pre-Rilascio Automatici**: eseguire `sh ./releaser.sh <VERSIONE> --dry-run` per eseguire `bun audit`, `npm run lint`, `npm test`, `npm run build:all`, `test-shim`, `ASan/UBSan` e verifica integrità `SHA256SUMS.txt` / `SHA512SUMS.txt`.
