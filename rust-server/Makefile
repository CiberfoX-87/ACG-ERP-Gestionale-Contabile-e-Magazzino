# Makefile per compilazione, verifica e installazione locale del server nativo Rust (acg-server)
SHELL := /bin/sh

-include config.mk

PREFIX      ?= /usr/local
BINDIR      ?= $(PREFIX)/bin
DATADIR     ?= $(PREFIX)/share/acg-server
PROFILE     ?= release
CARGO_FLAGS ?= --release
TARGET_FLAG ?=
EXE_PATH    ?= target/$(PROFILE)/acg-server
CARGO       ?= $(shell command -v cargo 2>/dev/null)
INSTALL     ?= install
DESTDIR     ?=

.PHONY: all build debug release test check fmt clippy run install uninstall clean help ensure-cargo

all: build

help:
	@echo "Target disponibili per Server Monolitico Rust su Socket IPC (esecuzione locale senza Docker):"
	@echo "  make build      - Compila acg-server secondo config.mk (predefinito: release)"
	@echo "  make debug      - Compila in modalita' debug"
	@echo "  make release    - Compila in modalita' release"
	@echo "  make test       - Esegue i test unitari e integrazione Socket IPC del workspace server"
	@echo "  make check      - Verifica la compilazione senza generare l'eseguibile"
	@echo "  make fmt        - Verifica formattazione codice (cargo fmt --check)"
	@echo "  make clippy     - Analisi statica con cargo clippy"
	@echo "  make run        - Compila ed esegue acg-server in locale (carica .env se presente)"
	@echo "  make install    - Installa acg-server, migrazioni SQL e .env.example in PREFIX"
	@echo "  make uninstall  - Rimuove acg-server da PREFIX"
	@echo "  make clean      - Pulisce target/ e config.mk"

ensure-cargo:
	@if [ -z "$(CARGO)" ] || [ ! -x "$(CARGO)" ]; then \
		echo "Errore: toolchain Rust ('cargo') non trovata nel PATH." >&2; \
		echo "Installare Rust tramite https://rustup.rs/ e rieseguire ./configure && make." >&2; \
		exit 1; \
	fi

build: ensure-cargo
	$(CARGO) build --bin acg-server $(CARGO_FLAGS) $(TARGET_FLAG)

debug: ensure-cargo
	$(CARGO) build --bin acg-server $(TARGET_FLAG)

release: ensure-cargo
	$(CARGO) build --bin acg-server --release $(TARGET_FLAG)

test: ensure-cargo
	$(CARGO) test --workspace $(TARGET_FLAG)

check: ensure-cargo
	$(CARGO) check --workspace $(TARGET_FLAG)

fmt: ensure-cargo
	$(CARGO) fmt --all -- --check

clippy: ensure-cargo
	$(CARGO) clippy --workspace --all-targets -- -D warnings

run: build
	@if [ -f ".env" ]; then \
		set -a; . ./.env; set +a; \
	fi; \
	./$(EXE_PATH)

install: build
	$(INSTALL) -d "$(DESTDIR)$(BINDIR)" "$(DESTDIR)$(DATADIR)/migrations"
	$(INSTALL) -m 0755 "$(EXE_PATH)" "$(DESTDIR)$(BINDIR)/acg-server"
	$(INSTALL) -m 0644 ".env.example" "$(DESTDIR)$(DATADIR)/.env.example"
	cp -R crates/server/migrations/. "$(DESTDIR)$(DATADIR)/migrations/"
	@echo "Installazione server Rust completata: $(DESTDIR)$(BINDIR)/acg-server"

uninstall:
	rm -f "$(DESTDIR)$(BINDIR)/acg-server"
	rm -rf "$(DESTDIR)$(DATADIR)"

clean:
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(CARGO) clean; \
	else \
		rm -rf target; \
	fi
	rm -f config.mk
