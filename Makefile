# Makefile principale - ACG ERP (Soluzione Monolitica Fortran 2018 su Socket IPC; compilazione locale prioritaria)
SHELL := /bin/sh

-include config.mk

PREFIX  ?= /usr/local
FC      ?= $(shell command -v gfortran 2>/dev/null)
CC      ?= $(shell command -v gcc 2>/dev/null || command -v cc 2>/dev/null)
DOCKER  ?= $(shell command -v docker 2>/dev/null)
NODE    ?= $(shell command -v node 2>/dev/null)
NPM     ?= $(shell command -v npm 2>/dev/null)
NPX     ?= $(shell command -v npx 2>/dev/null)
DESTDIR ?=
INSTALL ?= install

.PHONY: all build-local server client server-fortran client-fortran run-server run-client test test-shim release install clean help docker-build docker-up docker-down web server-node run-dev run-local lint

all: build-local

build-local:
	@if [ -z "$(FC)" ]; then \
		echo "Avviso: compilatore 'gfortran' non trovato nel PATH; verifica solo dello shim C11." >&2; \
		$(MAKE) -C fortran test-shim CC="$(CC)"; \
	else \
		$(MAKE) -C fortran all FC="$(FC)" CC="$(CC)"; \
	fi

help:
	@echo "Target disponibili ACG ERP — Applicazione Monolitica Fortran 2018 su Socket IPC (Unix/TCP):"
	@echo "  make all / build-local - Compila in locale server (acg-server) e client PDL (acg-pdl) in Fortran"
	@echo "  make server            - Compila il server monolitico Fortran acg-server"
	@echo "  make client            - Compila il client terminale monolitico Fortran acg-pdl"
	@echo "  make run-server        - Compila ed esegue in locale acg-server su Socket nativo"
	@echo "  make run-client        - Compila ed esegue in locale il client PDL acg-pdl"
	@echo "  make test              - Esegue i test Fortran (gfortran) + C11 (gcc) + Node/TS se presenti"
	@echo "  make test-shim         - Compila ed esegue i test C11 di Socket IPC e SHA-512/HMAC-SHA512"
	@echo "  make release           - Genera archivio sorgenti/binari release locale + checksum SHA256/SHA512"
	@echo "  make install           - Installa acg-server e acg-pdl in PREFIX ($(PREFIX))/bin"
	@echo "  make clean             - Pulisce build/, bin/, config.mk e artefatti temporanei"
	@echo ""
	@echo "Target opzionali container (Docker NON obbligatorio):"
	@echo "  make docker-build      - Costruisce immagine Docker opzionale per acg-server Fortran su Socket TCP 9443"
	@echo "  make docker-up         - Avvia container acg-server-fortran con docker compose"
	@echo "  make docker-down       - Arresta i container docker compose"

server: server-fortran

server-fortran:
	$(MAKE) -C fortran server FC="$(FC)" CC="$(CC)"

client: client-fortran

client-fortran:
	$(MAKE) -C fortran client FC="$(FC)" CC="$(CC)"

run-server: server-fortran
	./fortran/bin/acg-server

run-client: client-fortran
	./fortran/bin/acg-pdl

test-shim:
	$(MAKE) -C fortran test-shim CC="$(CC)"

test:
	@if [ -n "$(FC)" ]; then \
		$(MAKE) -C fortran test FC="$(FC)" CC="$(CC)"; \
	else \
		echo "Avviso: 'gfortran' non presente; esecuzione test shim C11 Socket/SHA-512." >&2; \
		$(MAKE) -C fortran test-shim CC="$(CC)"; \
	fi
	@if [ -n "$(NPX)" ] && [ -x "$(NPX)" ] && [ -d "node_modules" ]; then \
		$(NPX) --yes tsx --test src/utils/*.test.ts server/*.test.ts; \
	fi

install: server-fortran client-fortran
	$(INSTALL) -d -m 0755 "$(DESTDIR)$(PREFIX)/bin"
	$(INSTALL) -m 0755 fortran/bin/acg-server "$(DESTDIR)$(PREFIX)/bin/acg-server"
	$(INSTALL) -m 0755 fortran/bin/acg-pdl "$(DESTDIR)$(PREFIX)/bin/acg-pdl"

docker-build:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato. Usare 'make build-local && make run-server' per eseguire in locale." >&2; exit 1; \
	fi
	$(DOCKER) build -t acg-server-fortran:3.0.0 -f Dockerfile.fortran .

docker-up:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato. Usare 'make build-local && make run-server' per eseguire in locale." >&2; exit 1; \
	fi
	$(DOCKER) compose -f docker-compose.yml up -d --build

docker-down:
	@if [ -z "$(DOCKER)" ] || [ ! -x "$(DOCKER)" ]; then \
		echo "Errore: Docker non installato." >&2; exit 1; \
	fi
	$(DOCKER) compose -f docker-compose.yml down

release:
	sh ./scripts/build-release.sh

clean:
	$(MAKE) -C fortran clean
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
