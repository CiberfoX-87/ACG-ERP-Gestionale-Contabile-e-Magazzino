# Politica di Sicurezza (Security Policy) — ACG ERP

## Versioni Supportate

| Versione | Stato Supporto | Crittografia & Conformità |
|---|---|---|
| `2.0.x` | Attivamente supportata | Quantum-Ready (`ML-KEM-768` + `X25519` + `ML-DSA-65` + `AES-256-GCM` + `SHA3-512` + `scrypt N=32768`), NIS2, GDPR |
| `1.7.x` | Solo correzioni critiche | Hardening base (`SHA-256` / `scrypt`) — consigliato aggiornamento a `2.0.x` |
| `< 1.7` | Non supportata | Aggiornare a `2.0.x` |

## Segnalazione Vulnerabilità (Coordinated Disclosure)

**Non aprire issue pubbliche su GitHub per segnalare vulnerabilità di sicurezza o esposizioni di dati.**

Per segnalare una vulnerabilità in modo riservato:
1. Accedere alla scheda **Security** del repository GitHub e selezionare **Report a vulnerability** (*GitHub Private Vulnerability Reporting*).
2. Includere una descrizione tecnica chiara, i passaggi minimi per riprodurre il problema (PoC non distruttiva), la componente interessata (`server/`, `src/`, `client/`, `rust-server/`, `Dockerfile`) e l'impatto stimato.

### Tempi di Risposta (Allineamento NIS2 Art. 23 & GDPR Art. 33)
- **Entro 24 ore**: presa in carico e conferma ricezione (allerta precoce CSIRT interna).
- **Entro 72 ore**: valutazione preliminare dell'impatto, classificazione severità e notifica Eventuali Data Breach ex Art. 33 GDPR.
- **Entro 14 giorni**: rilascio della patch di sicurezza o piano di mitigazione concordato con il segnalante.

## Postura Crittografica e Architetturale
- **Post-Quantum Cryptography (NIST FIPS 203 / FIPS 204)**:
  - Scambio chiavi ibrido `ML-KEM-768` + `X25519` + `AES-256-GCM` con `HKDF/SHA3-512` per il vault locale (`PQC1:`).
  - Firme digitali post-quantistiche `ML-DSA-65` verificabili tramite `/api/crypto/pqc-self-test`.
  - Digest e concatenazione log tamper-evident `SHA3-512` / `HMAC-SHA3-512` (margine post-quantistico 256-bit contro algoritmo di Grover).
  - Derivazione password amministratore `scrypt (N=32768, r=8, p=1)` con blocco anti brute-force (`CPF9108`, 5 tentativi / 60s).
  - Server Rust/MariaDB con blind index `HMAC-SHA512` (`CHAR(128)`) e cifratura OpenPGP `AES256` / `SHA512`.
- **Anti-SSRF & Path Confinement**: validazione host privati/loopback e blocco redirect 3xx su endpoint OAuth2/REST; isolamento filesystem su upload CSV e blocco file interni/`.env*`/`release-artifacts`/`.git*` sul server statico.
- **Controlli Accessi, Input & Fail-Closed**: esportazione portabilità GDPR Art. 20 protetta da autenticazione Bearer amministratore; prevenzione prototype pollution (`__proto__`/`constructor`/`prototype`) in parsing CSV e mappature REST; neutralizzazione formule negli export CSV contabili; politica fail-closed su `ACG_PDL_TOKEN` (>= 16 caratteri) e pulizia automatica RAII dei file temporanei cifrati GPG nel server Rust, applicati uniformemente sia in esecuzione locale nativa (`npm run start:local` / `make run-local` / `make run-rust-server`) sia nel deployment Docker opzionale.
