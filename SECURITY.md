# Politica di Sicurezza (Security Policy) — ACG ERP

## Versioni Supportate

| Versione | Stato Supporto | Architettura & Crittografia |
|---|---|---|
| `3.0.x` | Attivamente supportata | Monolite Fortran 2018 su Socket IPC (`unix://` / `tcp://`), FIPS 180-4 `SHA-512` & `HMAC-SHA512`, fail-closed `ACG_PDL_TOKEN` |
| `2.0.x` | Sostituita da `3.0.x` | Precedente stack Rust Socket IPC |
| `< 2.0` | Non supportata | Aggiornare a `3.0.x` |

## Segnalazione Vulnerabilità (Coordinated Disclosure)

**Non aprire issue pubbliche su GitHub per segnalare vulnerabilità di sicurezza.**

1. Usare la scheda **Security -> Report a vulnerability** (*GitHub Private Vulnerability Reporting*).
2. Descrivere i passaggi minimi di riproduzione, la componente interessata (`fortran/common/`, `fortran/server/`, `fortran/client/`, `server.ts`) e l'impatto stimato.

### Tempi di Risposta (NIS2 Art. 23 & GDPR Art. 33)
- **Entro 24 ore**: presa in carico e conferma ricezione.
- **Entro 72 ore**: valutazione impatto e notifica eventuale Data Breach.
- **Entro 14 giorni**: rilascio correzione o piano di mitigazione.

## Postura Crittografica e Sicurezza Socket IPC
- **Monolite Fortran senza Webserver**: `acg-server` e `acg-pdl` comunicano solo tramite Socket IPC binario (`[u32 BE][payload]`, massimo `2 MiB`, timeout I/O `30s`, tetto `256` connessioni concorrenti con risposta `CPF8016`).
- **Autenticazione Fail-Closed a Tempo Costante**: `ACG_PDL_TOKEN` (>= 16 caratteri) e `ACG_ADMIN_PASSWORD` verificati con `acg_ct_eq`, blocco brute-force `CPF9108` dopo 5 errori e controllo privilegi amministrativi su `RESET_SYSTEM` / `POST /api/system/reset`.
- **Protezione Dati a Riposo**: vault salvato con scrittura atomica e permessi `0600`, sigillo `HMAC-SHA512`, blind index P.IVA e catena log audit `APP` / `SYS_ADMIN` concatenata `SHA-512`.
