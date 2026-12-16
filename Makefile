# Makefile principale - ACG ERP (Interfaccia Web/Server + Client PDL + Server Rust)
SHELL := /bin/sh

-include config.mk

PREFIX  ?= /usr/local
NODE    ?= $(shell command -v node 2>/dev/null)
NPM     ?= $(shell command -v npm 2>/dev/null)
NPX     ?= $(shell command -v npx 2>/dev/null)
CARGO   ?= $(shell command -v cargo 2>/dev/null)
DESTDIR ?=
INSTALL ?= install

.PHONY: all web client server-rust docker-build docker-up docker-down release test lint install clean help

all: web
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(MAKE) -C client build; \
	else \
		echo "Nota: 'cargo' non rilevato; build web completata. Installare Rust per compilare anche ./client/."; \
	fi

help:
	@echo "Target disponibili ACG ERP:"
	@echo "  make all          - Compila l'applicazione Web (e il client PDL se Cargo e' presente)"
	@echo "  make web          - Compila bundle frontend Vite/React (npm run build)"
	@echo "  make client       - Compila il client terminale nativo in client/"
	@echo "  make server-rust  - Compila il server Rust/MariaDB/GPG in rust-server/"
	@echo "  make docker-build - Costruisce l'immagine Docker hardened del server ERP"
	@echo "  make docker-up    - Avvia il server ERP in container con docker compose"
	@echo "  make release      - Genera archivi multipiattaforma e checksum SHA256/SHA512"
	@echo "  make test         - Esegue tutti i test TypeScript (e Rust se Cargo e' presente)"
	@echo "  make lint         - Verifica tipi TypeScript (npm run lint)"
	@echo "  make install      - Installa client PDL (se compilabile) e asset web in PREFIX"
	@echo "  make clean        - Rimuove build, cache e config.mk"

web:
	@if [ -z "$(NPM)" ] || [ ! -x "$(NPM)" ]; then \
		echo "Errore: npm non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPM) run build

client:
	$(MAKE) -C client build

server-rust:
	@if [ -z "$(CARGO)" ] || [ ! -x "$(CARGO)" ]; then \
		echo "Errore: toolchain Rust ('cargo') non trovata nel PATH." >&2; exit 1; \
	fi
	cd rust-server && $(CARGO) build --release

docker-build:
	docker build -t acg-erp-server:2.0.0 -f Dockerfile .

docker-up:
	docker compose up -d --build

docker-down:
	docker compose down

release:
	sh ./scripts/build-release.sh

test:
	@if [ -z "$(NPX)" ] || [ ! -x "$(NPX)" ]; then \
		echo "Errore: npx non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPX) --yes tsx --test src/utils/*.test.ts server/*.test.ts
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(MAKE) -C client test; \
	fi

lint:
	@if [ -z "$(NPM)" ] || [ ! -x "$(NPM)" ]; then \
		echo "Errore: npm non trovato nel PATH." >&2; exit 1; \
	fi
	$(NPM) run lint

install: web
	$(INSTALL) -d "$(DESTDIR)$(PREFIX)/share/acg-erp/web"
	cp -R dist/. "$(DESTDIR)$(PREFIX)/share/acg-erp/web/"
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(MAKE) -C client install; \
	else \
		echo "Nota: installazione client PDL saltata ('cargo' non presente)."; \
	fi

clean:
	@if [ -n "$(NPM)" ] && [ -x "$(NPM)" ]; then \
		$(NPM) run clean; \
	else \
		rm -rf dist; \
	fi
	$(MAKE) -C client clean
	rm -f config.mk
