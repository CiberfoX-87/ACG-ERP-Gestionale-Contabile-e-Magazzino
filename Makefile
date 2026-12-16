# Makefile principale - ACG ERP (Soluzione Monolitica Rust su Socket IPC; compilazione ed esecuzione locale prioritaria)
SHELL := /bin/sh

-include config.mk

PREFIX  ?= /usr/local
CARGO   ?= $(shell command -v cargo 2>/dev/null)
DOCKER  ?= $(shell command -v docker 2>/dev/null)
NODE    ?= $(shell command -v node 2>/dev/null)
NPM     ?= $(shell command -v npm 2>/dev/null)
NPX     ?= $(shell command -v npx 2>/dev/null)
DESTDIR ?=
INSTALL ?= install

.PHONY: all build-local server client server-rust run-server run-rust-server run-client test release install clean help docker-build docker-up docker-down web server-node run-dev run-local lint

all: build-local

build-local:
	@if [ -z "$(CARGO)" ] || [ ! -x "$(CARGO)" ]; then \
		echo "Errore: toolchain Rust ('cargo') non trovata nel PATH." >&2; \
		echo "Installare Rust (https://rustup.rs/) per compilare i binari monolitici acg-server e acg-pdl." >&2; \
		exit 1; \
	fi
	$(MAKE) -C rust-server build
	$(MAKE) -C client build

help:
	@echo "Target disponibili ACG ERP — Applicazione Monolitica Rust su Socket IPC (Unix/TCP):"
	@echo "  make all / build-local - Compila in locale server monolitico (acg-server) e client monolitico (acg-pdl)"
	@echo "  make server            - Compila il server monolitico acg-server (Socket IPC, nessun webserver)"
	@echo "  make client            - Compila il client terminale monolitico acg-pdl (Socket IPC)"
	@echo "  make run-server        - Compila ed esegue in locale acg-server su Socket nativo (senza Docker)"
	@echo "  make run-client        - Compila ed esegue in locale il client PDL acg-pdl"
	@echo "  make test              - Esegue i test automatici Rust (client + server) e verifiche ausiliarie"
	@echo "  make release           - Genera archivio sorgenti/binari release locale + checksum SHA256/SHA512"
	@echo "  make install           - Installa acg-server e acg-pdl in PREFIX ($(PREFIX))"
	@echo "  make clean             - Pulisce target/, config.mk e artefatti temporanei"
	@echo ""
	@echo "Target opzionali container (Docker NON obbligatorio):"
	@echo "  make docker-build      - Costruisce immagine Docker opzionale per acg-server su Socket TCP 9443"
	@echo "  make docker-up         - Avvia container acg-server + MariaDB con docker compose"
	@echo "  make docker-down       - Arresta i container docker compose"

server: server-rust

server-rust:
	$(MAKE) -C rust-server build

client:
	$(MAKE) -C client build

run-server: run-rust-server

run-rust-server:
	$(MAKE) -C rust-server run

run-client:
	$(MAKE) -C client build
	./client/target/release/acg-pdl

docker-build:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato. Usare 'make build-local && make run-server' per eseguire in locale." >&2; exit 1; \
	fi
	$(DOCKER) build -t acg-server-monolith:2.0.0 -f rust-server/deploy/Dockerfile.server rust-server

docker-up:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato. Usare 'make build-local && make run-server' per eseguire in locale." >&2; exit 1; \
	fi
	$(DOCKER) compose -f rust-server/deploy/docker-compose.yml up -d --build

docker-down:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato." >&2; exit 1; \
	fi
	$(DOCKER) compose -f rust-server/deploy/docker-compose.yml down

release:
	sh ./scripts/build-release.sh

test:
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(MAKE) -C rust-server test; \
		$(MAKE) -C client test; \
	else \
		echo "Avviso: 'cargo' non presente; test Rust saltati." >&2; \
	fi
	@if [ -n "$(NPX)" ] && [ -x "$(NPX)" ] && [ -d "node_modules" ]; then \
		$(NPX) --yes tsx --test src/utils/*.test.ts server/*.test.ts; \
	fi

install: build-local
	$(MAKE) -C rust-server install PREFIX="$(PREFIX)" DESTDIR="$(DESTDIR)"
	$(MAKE) -C client install PREFIX="$(PREFIX)" DESTDIR="$(DESTDIR)"

clean:
	$(MAKE) -C client clean
	$(MAKE) -C rust-server clean
	rm -rf dist dist-server config.mk

# Target secondari di verifica ambiente TypeScript/Node se presenti
web:
	$(NPM) run build

server-node:
	$(NPM) run build:server

run-dev:
	$(NPM) run dev

run-local:
	NODE_ENV=production $(NODE) dist-server/server.mjs

lint:
	$(NPM) run lint
