# Makefile per la suite monolitica ACG ERP Fortran 2018 (Server + Client PDL + Test)
SHELL := /bin/sh

-include ../config.mk

ifeq ($(origin FC), default)
  FC := gfortran
endif
ifeq ($(strip $(FC)),)
  FC := gfortran
endif
ifeq ($(origin CC), default)
  CC := gcc
endif
ifeq ($(strip $(CC)),)
  CC := gcc
endif

FFLAGS  ?= -O2 -std=f2018 -Wall -Wextra -Werror -cpp -Jbuild/mod -Ibuild/mod
CFLAGS  ?= -O2 -std=c11 -Wall -Wextra -Werror

BUILD_DIR := build
MOD_DIR   := $(BUILD_DIR)/mod
BIN_DIR   := bin

ifeq ($(OS),Windows_NT)
  EXE_EXT := .exe
  LD_SOCK := -static -static-libgfortran -static-libgcc -Wl,--stack,16777216 -lws2_32
else
  EXE_EXT :=
  LD_SOCK :=
endif

COMMON_C    := common/acg_socket_shim.c
COMMON_F90  := common/acg_kinds.f90 \
               common/acg_models.f90 \
               common/acg_compliance.f90 \
               common/acg_crypto.f90 \
               common/acg_seed.f90 \
               common/acg_engine.f90 \
               common/acg_sdi_ddt_pdf.f90 \
               common/acg_protocol.f90

SERVER_MODS := server/acg_audit.f90 \
               server/acg_vault.f90 \
               server/acg_config.f90 \
               server/acg_server_handler.f90

CLIENT_MODS := client/acg_menu_tree.f90 \
               client/acg_pdl_config.f90 \
               client/acg_tui.f90

SHIM_OBJ    := $(BUILD_DIR)/acg_socket_shim.o
SERVER_BIN  := $(BIN_DIR)/acg-server$(EXE_EXT)
CLIENT_BIN  := $(BIN_DIR)/acg-pdl$(EXE_EXT)
TEST_BIN    := $(BIN_DIR)/acg-tests$(EXE_EXT)
CTEST_BIN   := $(BIN_DIR)/acg-shim-test$(EXE_EXT)

.PHONY: all server client test test-shim clean dirs

all: server client

dirs:
	@mkdir -p $(BUILD_DIR) $(MOD_DIR) $(BIN_DIR) ../data

$(SHIM_OBJ): $(COMMON_C) | dirs
	$(CC) $(CFLAGS) -c $(COMMON_C) -o $(SHIM_OBJ)

server: $(SHIM_OBJ) | dirs
	$(FC) $(FFLAGS) $(COMMON_F90) $(SERVER_MODS) server/acg_server_main.f90 $(SHIM_OBJ) -o $(SERVER_BIN) $(LD_SOCK)

client: $(SHIM_OBJ) | dirs
	$(FC) $(FFLAGS) $(COMMON_F90) $(CLIENT_MODS) client/acg_client_main.f90 $(SHIM_OBJ) -o $(CLIENT_BIN) $(LD_SOCK)

test-shim: $(SHIM_OBJ) | dirs
	$(CC) $(CFLAGS) tests/acg_shim_test.c $(SHIM_OBJ) -o $(CTEST_BIN) $(LD_SOCK)
	$(CTEST_BIN)

test: test-shim | dirs
	$(FC) $(FFLAGS) $(COMMON_F90) $(SERVER_MODS) client/acg_menu_tree.f90 tests/acg_test_suite.f90 $(SHIM_OBJ) -o $(TEST_BIN) $(LD_SOCK)
	$(TEST_BIN)

clean:
	rm -rf $(BUILD_DIR) $(BIN_DIR) *.mod *.o
