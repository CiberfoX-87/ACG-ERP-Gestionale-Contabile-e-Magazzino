# Politica di Sicurezza (Security Policy) — ACG ERP

## Versioni Supportate

| Versione | Stato Supporto | Architettura & Crittografia |
|---|---|---|
| `2.0.x` | Attivamente supportata | Monoliti Rust su Socket IPC (`unix://` / `tcp://`), `OpenPGP AES256/SHA512`, `HMAC-SHA512`, fail-closed `ACG_PDL_TOKEN` |
| `1.7.x` | Fine supporto consigliato aggiornamento | Architettura precedente — aggiornare a `2.0.x` (Socket IPC senza webserver) |
| `< 1.7` | Non supportata | Aggiornare a `2.0.x` |

## Segnalazione Vulnerabilità (Coordinated Disclosure)

**Non aprire issue pubbliche su GitHub per segnalare vulnerabilità di sicurezza o esposizioni di dati.**

Per segnalare una vulnerabilità in modo riservato:
1. Accedere alla scheda **Security** del repository GitHub e selezionare **Report a vulnerability** (*GitHub Private Vulnerability Reporting*).
2. Includere una descrizione tecnica chiara, i passaggi minimi per riprodurre il problema (PoC non distruttiva), la componente interessata (`rust-server/`, `client/`, `crates/shared/`, packaging) e l'impatto stimato.

### Tempi di Risposta (Allineamento NIS2 Art. 23 & GDPR Art. 33)
- **Entro 24 ore**: presa in carico e conferma ricezione (allerta precoce CSIRT interna).
- **Entro 72 ore**: valutazione preliminare dell'impatto, classificazione severità e notifica Eventuali Data Breach ex Art. 33 GDPR.
- **Entro 14 giorni**: rilascio della patch di sicurezza o piano di mitigazione concordato con il segnalante.

## Postura Crittografica e Sicurezza Socket IPC
- **Eliminazione Completa del Webserver (Stack Monolitico Rust)**: né il server (`acg-server`) né il client (`acg-pdl`) espongono o interrogano endpoint HTTP/REST; la superficie d'attacco web è azzerata per progettazione.
- **Protocollo Binario Bounded e Controllo Concorrenza sul Socket**:
  - Framing `[u32 big-endian][JSON UTF-8]` con limite rigoroso `MAX_SOCKET_FRAME_BYTES = 2 MiB`, timeout I/O (`30s`) e tetto massimo di connessioni simultanee (`MAX_CONCURRENT_PDL_CONNECTIONS = 256` tramite `tokio::sync::Semaphore`, risposta `CPF8016` a saturazione).
  - Validazione stretta degli indirizzi `unix://` (prevenzione `..`, directory socket `0700`, permessi socket `0660`) e `tcp://host:porta`, con rifiuto esplicito di `http://` / `https://`.
- **Autenticazione Fail-Closed a Tempo Costante & Azioni Amministrative**:
  - `ACG_PDL_TOKEN` obbligatorio (>= 16 caratteri) confrontato con `subtle::ConstantTimeEq` su ogni richiesta RPC dati/scrittura.
  - Operazioni distruttive o amministrative sul backend gateway (`POST /api/system/reset`, esportazioni GDPR, log `SYS_ADMIN`) protette da sessione Bearer amministratore, con rilevazione IP autorevole da socket TCP.
  - Sanitizzazione degli identificativi PDL/utente (`[A-Z0-9_-]{1,32}`) per bloccare injection ANSI sui terminali.
- **Protezione Dati a Riposo (Quantum-Ready Symmetric/Hash Margin)**:
  - Cifratura OpenPGP `AES-256` + `SHA-512` tramite GnuPG (con supporto chiavi post-quantistiche Kyber/ML-KEM su GnuPG >= 2.5) per l'archivio monolitico locale (scritture atomiche con file `0600`) e per MariaDB.
  - Blind index e sigillo integrità `HMAC-SHA512` (margine 256-bit contro algoritmo di Grover), chiave segreta obbligatoria >= 32 byte, query parametrizzate (`sqlx`) e pulizia RAII garantita dei file temporanei cifrati (`TempFileGuard`).
- **Privacy Errori**: i dettagli infrastrutturali (DB/GPG/filesystem) vengono registrati solo nei log server e mai restituiti sui frame socket verso il client PDL.
