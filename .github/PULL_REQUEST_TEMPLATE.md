## Descrizione delle modifiche (in italiano)

<!-- Descrivi in italiano cosa modifica questa Pull Request e quali componenti (Web/Node.js, Server Express, Client PDL, Server Rust, Docker opzionale) sono coinvolti. -->

## Messaggi di Commit
- [ ] Tutti i messaggi di commit di questa Pull Request sono **scritti in italiano** (seguendo `.gitmessage` e `CONTRIBUTING.md`)

## Checklist di Verifica Compilazione & Sicurezza Locale
- [ ] Compilazione locale completata senza dipendere da Docker (`./configure && make all` o `npm run build:all`)
- [ ] `npm run lint` superato senza errori TypeScript
- [ ] Test unitari (`make test` / `npm test`) superati
- [ ] Nessun segreto, token o credenziale hardcoded nel codice
- [ ] Conformità NIS2 / GDPR e validazione input server-side verificate
- [ ] `CHANGELOG.md` e `README.md` aggiornati se applicabile
