# Makefile principale - ACG ERP (Compilazione ed esecuzione locale prioritaria; Docker opzionale)
SHELL := /bin/sh

-include config.mk

PREFIX  ?= /usr/local
NODE    ?= $(shell command -v node 2>/dev/null)
NPM     ?= $(shell command -v npm 2>/dev/null)
NPX     ?= $(shell command -v npx 2>/dev/null)
CARGO   ?= $(shell command -v cargo 2>/dev/null)
DOCKER  ?= $(shell command -v docker 2>/dev/null)
DESTDIR ?=
INSTALL ?= install

.PHONY: all build-local web server-node client server-rust run-dev run-local run-client run-rust-server docker-build docker-up docker-down release test lint install clean help

all: build-local

build-local: web server-node
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(MAKE) -C client build; \
		$(MAKE) -C rust-server build; \
	else \
		echo "Nota: 'cargo' non rilevato; build locale Web + Server Node.js completata."; \
		echo "      Installare Rust (https://rustup.rs/) per compilare in locale anche client/ e rust-server/."; \
	fi

help:
	@echo "Target disponibili ACG ERP (Esecuzione e Compilazione Locale senza Docker):"
	@echo "  make all / build-local - Compila in locale UI Web, Server Node.js (+ client/ e rust-server/ se Cargo presente)"
	@echo "  make web               - Compila bundle frontend Vite/React in dist/"
	@echo "  make server-node       - Compila server produzione Node.js standalone in dist-server/server.mjs"
	@echo "  make client            - Compila il client terminale nativo PDL in client/"
	@echo "  make server-rust       - Compila il server nativo Rust/MariaDB/GPG in rust-server/"
	@echo "  make run-dev           - Avvia in locale il server Node.js in modalita' sviluppo (porta 3000)"
	@echo "  make run-local         - Compila e avvia in locale il server Node.js standalone (senza Docker)"
	@echo "  make run-client        - Compila ed esegue in locale il client PDL"
	@echo "  make run-rust-server   - Compila ed esegue in locale il server Rust nativo (senza Docker)"
	@echo "  make test              - Esegue tutti i test automatici TypeScript (e Rust se Cargo presente)"
	@echo "  make lint              - Verifica tipi TypeScript (npm run lint)"
	@echo "  make release           - Genera archivio release locale + sorgenti nativi + checksum SHA256/SHA512"
	@echo "  make install           - Installa web UI, binario CLI locale 'acg-erp-server' (+ binari Rust se presenti)"
	@echo "  make clean             - Pulisce dist/, dist-server/, target/ e config.mk"
	@echo ""
	@echo "Target opzionali container (Docker NON obbligatorio):"
	@echo "  make docker-build      - Costruisce immagine Docker del server Node.js"
	@echo "  make docker-up         - Avvia il server Node.js in container con docker compose"
	@echo "  make docker-down       - Arresta il container docker compose"

web:
	@if [ -z "$(NPM)" ] || [ ! -x "$(NPM)" ]; then \
		echo "Errore: npm non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPM) run build

server-node:
	@if [ -z "$(NPM)" ] || [ ! -x "$(NPM)" ]; then \
		echo "Errore: npm non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPM) run build:server

client:
	$(MAKE) -C client build

server-rust:
	$(MAKE) -C rust-server build

run-dev:
	@if [ -z "$(NPM)" ] || [ ! -x "$(NPM)" ]; then \
		echo "Errore: npm non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPM) run dev

run-local: web server-node
	@if [ -z "$(NODE)" ] || [ ! -x "$(NODE)" ]; then \
		echo "Errore: node non trovato nel PATH." >&2; exit 1; \
	fi
	NODE_ENV=production $(NODE) dist-server/server.mjs

run-client:
	$(MAKE) -C client build
	./client/target/release/acg-pdl

run-rust-server:
	$(MAKE) -C rust-server run

docker-build:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato. Usare 'make build-local && make run-local' per compilare e avviare in locale." >&2; exit 1; \
	fi
	$(DOCKER) build -t acg-erp-server:2.0.0 -f Dockerfile .

docker-up:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato. Usare 'make build-local && make run-local' per eseguire in locale." >&2; exit 1; \
	fi
	$(DOCKER) compose up -d --build

docker-down:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato." >&2; exit 1; \
	fi
	$(DOCKER) compose down

release:
	sh ./scripts/build-release.sh

test:
	@if [ -z "$(NPX)" ] || [ ! -x "$(NPX)" ]; then \
		echo "Errore: npx non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPX) --yes tsx --test src/utils/*.test.ts server/*.test.ts
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(MAKE) -C client test; \
		$(MAKE) -C rust-server test; \
	fi

lint:
	@if [ -z "$(NPM)" ] || [ ! -x "$(NPM)" ]; then \
		echo "Errore: npm non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPM) run lint

install: web server-node
	$(INSTALL) -d "$(DESTDIR)$(PREFIX)/share/acg-erp/web" "$(DESTDIR)$(PREFIX)/share/acg-erp/server" "$(DESTDIR)$(PREFIX)/bin"
	cp -R dist/. "$(DESTDIR)$(PREFIX)/share/acg-erp/web/"
	cp -R dist-server/. "$(DESTDIR)$(PREFIX)/share/acg-erp/server/"
	cp -R node_modules "$(DESTDIR)$(PREFIX)/share/acg-erp/"
	cp package.json "$(DESTDIR)$(PREFIX)/share/acg-erp/package.json"
	printf '%s\n' \
		'#!/usr/bin/env sh' \
		'set -eu' \
		"cd \"$(PREFIX)/share/acg-erp\"" \
		'export NODE_ENV="$${NODE_ENV:-production}"' \
		'exec node server/server.mjs "$$@"' > "$(DESTDIR)$(PREFIX)/bin/acg-erp-server"
	chmod 0755 "$(DESTDIR)$(PREFIX)/bin/acg-erp-server"
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(MAKE) -C client install; \
		$(MAKE) -C rust-server install; \
	else \
		echo "Nota: installazione binari nativi Rust saltata ('cargo' non presente). Web/Server Node installati in $(DESTDIR)$(PREFIX)."; \
	fi

clean:
	@if [ -n "$(NPM)" ] && [ -x "$(NPM)" ]; then \
		$(NPM) run clean; \
	else \
		rm -rf dist dist-server; \
	fi
	$(MAKE) -C client clean
	$(MAKE) -C rust-server clean
	rm -f config.mk
