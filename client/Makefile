# Makefile per il client terminale PDL nativo (acg-pdl)
SHELL := /bin/sh

-include config.mk

PREFIX      ?= /usr/local
BINDIR      ?= $(PREFIX)/bin
DATADIR     ?= $(PREFIX)/share/acg-pdl
PROFILE     ?= release
CARGO_FLAGS ?= --release
TARGET_FLAG ?=
BIN_EXT     ?=
EXE_PATH    ?= target/$(PROFILE)/acg-pdl$(BIN_EXT)
CARGO       ?= $(shell command -v cargo 2>/dev/null)
INSTALL     ?= install
DESTDIR     ?=

.PHONY: all build debug release test check fmt clippy install uninstall clean help ensure-cargo

all: build

help:
	@echo "Target disponibili per client ACG ERP PDL:"
	@echo "  make build      - Compila acg-pdl secondo config.mk (predefinito: release)"
	@echo "  make debug      - Compila in modalita' debug"
	@echo "  make release    - Compila in modalita' release"
	@echo "  make test       - Esegue i test unitari Rust del workspace client"
	@echo "  make check      - Verifica la compilazione senza collegare il binario"
	@echo "  make clippy     - Analisi statica con cargo clippy"
	@echo "  make fmt        - Verifica formattazione codice (cargo fmt --check)"
	@echo "  make install    - Installa acg-pdl e pdl-config.toml.example in PREFIX"
	@echo "  make uninstall  - Rimuove i file installati da PREFIX"
	@echo "  make clean      - Pulisce gli artefatti target/ e config.mk"

ensure-cargo:
	@if [ -z "$(CARGO)" ] || [ ! -x "$(CARGO)" ]; then \
		echo "Errore: toolchain Rust ('cargo') non trovata nel PATH." >&2; \
		echo "Installare Rust tramite https://rustup.rs/ e rieseguire ./configure && make." >&2; \
		exit 1; \
	fi

build: ensure-cargo
	$(CARGO) build $(CARGO_FLAGS) $(TARGET_FLAG)

debug: ensure-cargo
	$(CARGO) build $(TARGET_FLAG)

release: ensure-cargo
	$(CARGO) build --release $(TARGET_FLAG)

test: ensure-cargo
	$(CARGO) test --workspace $(TARGET_FLAG)

check: ensure-cargo
	$(CARGO) check --workspace $(TARGET_FLAG)

fmt: ensure-cargo
	$(CARGO) fmt --all -- --check

clippy: ensure-cargo
	$(CARGO) clippy --workspace --all-targets -- -D warnings

install: build
	$(INSTALL) -d "$(DESTDIR)$(BINDIR)" "$(DESTDIR)$(DATADIR)"
	$(INSTALL) -m 0755 "$(EXE_PATH)" "$(DESTDIR)$(BINDIR)/acg-pdl$(BIN_EXT)"
	$(INSTALL) -m 0644 "pdl-config.toml.example" "$(DESTDIR)$(DATADIR)/pdl-config.toml.example"
	@echo "Installazione completata: $(DESTDIR)$(BINDIR)/acg-pdl$(BIN_EXT)"

uninstall:
	rm -f "$(DESTDIR)$(BINDIR)/acg-pdl$(BIN_EXT)"
	rm -f "$(DESTDIR)$(DATADIR)/pdl-config.toml.example"
	-rmdir "$(DESTDIR)$(DATADIR)" 2>/dev/null || true

clean:
	@if [ -n "$(CARGO)" ] && [ -x "$(CARGO)" ]; then \
		$(CARGO) clean; \
	else \
		rm -rf target; \
	fi
	rm -f config.mk
