# Guida ai Contributi — ACG ERP

Grazie per contribuire a **ACG ERP**. Questo progetto privilegia la **compilazione e l'esecuzione locale diretta** su qualsiasi sistema operativo; Docker è supportato esclusivamente come opzione aggiuntiva per il deployment in container e non è mai obbligatorio.

---

## 1. Compilazione ed Esecuzione Locale (Senza Docker)

### A. Server Web/Node.js + Interfaccia Terminale
Requisiti: **Node.js `>= 20`** (raccomandato `22 LTS`) e **npm**.
```sh
npm install
cp .env.example .env

# Avvio rapido in sviluppo (porta 3000)
npm run dev

# Oppure compilazione completa locale (frontend + bundle server standalone) ed esecuzione diretta
./configure
make build-local
make run-local
```

### B. Client Terminale Nativo PDL (`./client/`)
Requisiti: **Rust & Cargo `>= 1.78`** e toolchain di sistema (`gcc`/`clang`, Visual Studio 2022 su Windows, Xcode Command Line Tools su macOS).
```sh
./configure --prefix=/usr/local --release
make client
make run-client
```
Script dedicati per piattaforma:
- **Linux**: `cd client/linux && ./build-linux.sh --release`
- **Windows (MSVC)**: `client\windows\AcgErpClient.sln` o `client\windows\build-windows.bat build Release x64`
- **macOS (Xcode)**: `client/apple/AcgErpClient.xcodeproj` o `cd client/apple && ./build-macos.sh --release --universal`

### C. Server Nativo Rust + MariaDB + GnuPG (`./rust-server/`)
```sh
cd rust-server
cp .env.example .env
./configure --prefix=/usr/local --release
make build
make test
make run
```

---

## 2. Convenzione Obbligatoria: Tutti i Messaggi di Commit in Italiano

**Ogni messaggio di commit del repository deve essere scritto in italiano** (compresi titolo, eventuale corpo esplicativo e note nei changelog/tag).

### Attivazione template e controllo automatico locale
Eseguendo `./configure` (oppure manualmente in Git):
```sh
git config commit.template .gitmessage
git config core.hooksPath .githooks
chmod +x .githooks/commit-msg
```

### Formato consigliato
```text
<tipo>(<ambito>): <descrizione sintetica in italiano all'infinito o participio>
```

Tipi principali:
- `feat`: nuova funzionalità (es. `feat(sdi): aggiunta gestione reverse charge TD16`)
- `fix`: correzione anomalia o bug (es. `fix(magazzino): corretto calcolo CMP su rettifiche`)
- `sicurezza`: mitigazioni, hardening, NIS2, GDPR, PQC (es. `sicurezza(server): autenticazione Bearer su export GDPR`)
- `build`: compilazione locale, script, `configure`, `Makefile` o Docker opzionale (es. `build(locale): supporto compilazione diretta senza Docker`)
- `docs`: documentazione, commenti sorgente, `README.md`, `CHANGELOG.md` (es. `docs(readme): aggiornata guida build locale e commit in italiano`)
- `test`: aggiunta o aggiornamento test automatici (es. `test(csv): aggiunta verifica neutralizzazione formule`)
- `refactor`: miglioramento strutturale codice senza cambio funzionale
- `chore`: manutenzione generale e workflow CI/CD

### Esempi corretti vs errati
- **Corretto**: `feat(pdl): abilitati tasti funzione F1-F12 nel client nativo`
- **Corretto**: `build(rust-server): aggiunti configure e Makefile per compilazione locale`
- **Corretto**: `docs: tradotti tutti i commenti sorgente e messaggi di commit in italiano`
- **Errato**: `fix bug`, `update readme`, `initial commit`, `wip`

---

## 3. Verifiche Prima della Pull Request
1. `npm run lint` (verifica TypeScript senza errori)
2. `make test` / `npm test` (tutti i test unitari e integrazione superati)
3. `make build-local` (compilazione locale completa funzionante senza Docker)
4. Se presente Cargo: `cargo fmt --all -- --check` e `cargo clippy --workspace --all-targets -- -D warnings`
