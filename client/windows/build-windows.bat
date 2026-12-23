@echo off
setlocal enabledelayedexpansion

REM Script di compilazione client e server nativi Fortran 2018 (acg-pdl.exe / acg-server.exe) su Windows
set "ACTION=%~1"
set "CONFIG=%~2"
set "ARCH=%~3"

if "%ACTION%"=="" set "ACTION=build"
if "%CONFIG%"=="" set "CONFIG=Release"
if "%ARCH%"=="" set "ARCH=x64"

set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..\..") do set "ROOT_DIR=%%~fI"
set "FORTRAN_DIR=%ROOT_DIR%\fortran"
set "OUT_DIR=%SCRIPT_DIR%bin\%CONFIG%-%ARCH%"

where gfortran >nul 2>&1
if errorlevel 1 (
    echo [ERRORE] Compilatore Fortran 'gfortran' non trovato nel PATH.
    echo Installare MSYS2 UCRT64 ^(pacman -S mingw-w64-ucrt-x86_64-gcc-fortran mingw-w64-ucrt-x86_64-gcc make^) o WinLibs.
    exit /b 1
)

where gcc >nul 2>&1
if errorlevel 1 (
    echo [ERRORE] Compilatore C 'gcc' non trovato nel PATH per lo shim Winsock2.
    exit /b 1
)

pushd "%FORTRAN_DIR%" >nul

if /I "%ACTION%"=="clean" (
    if exist build rmdir /s /q build
    if exist bin rmdir /s /q bin
    if exist "%OUT_DIR%" rmdir /s /q "%OUT_DIR%"
    popd >nul
    exit /b 0
)

if /I "%CONFIG%"=="Debug" (
    set "FFLAGS=-g -O0 -fcheck=all -std=f2018 -Wall -Wextra -Werror -cpp -Jbuild\mod -Ibuild\mod"
) else (
    set "FFLAGS=-O2 -std=f2018 -Wall -Wextra -Werror -cpp -Jbuild\mod -Ibuild\mod"
)

if not exist build\mod mkdir build\mod
if not exist bin mkdir bin
if not exist "%ROOT_DIR%\data" mkdir "%ROOT_DIR%\data"

echo [ACG ERP] Compilazione shim Winsock2 / SHA-512 C11...
gcc -O2 -std=c11 -Wall -Wextra -Werror -c common\acg_socket_shim.c -o build\acg_socket_shim.o
if errorlevel 1 goto :fail

set "COMMON_F90=common\acg_kinds.f90 common\acg_models.f90 common\acg_compliance.f90 common\acg_crypto.f90 common\acg_seed.f90 common\acg_engine.f90 common\acg_sdi_ddt_pdf.f90 common\acg_protocol.f90"
set "SERVER_MODS=server\acg_audit.f90 server\acg_vault.f90 server\acg_config.f90 server\acg_server_handler.f90"
set "CLIENT_MODS=client\acg_menu_tree.f90 client\acg_pdl_config.f90 client\acg_tui.f90"

if /I "%ACTION%"=="test" (
    echo [ACG ERP] Esecuzione suite test Fortran 2018 + Winsock2...
    gfortran %FFLAGS% %COMMON_F90% %SERVER_MODS% client\acg_menu_tree.f90 tests\acg_test_suite.f90 build\acg_socket_shim.o -o bin\acg-tests.exe -static -static-libgfortran -static-libgcc -Wl,--stack,16777216 -lws2_32
    if errorlevel 1 goto :fail
    bin\acg-tests.exe
    if errorlevel 1 goto :fail
    popd >nul
    exit /b 0
)

echo [ACG ERP] Compilazione Server Monolitico Fortran ^(acg-server.exe^)...
gfortran %FFLAGS% %COMMON_F90% %SERVER_MODS% server\acg_server_main.f90 build\acg_socket_shim.o -o bin\acg-server.exe -static -static-libgfortran -static-libgcc -Wl,--stack,16777216 -lws2_32
if errorlevel 1 goto :fail

echo [ACG ERP] Compilazione Client PDL Fortran ^(acg-pdl.exe^)...
gfortran %FFLAGS% %COMMON_F90% %CLIENT_MODS% client\acg_client_main.f90 build\acg_socket_shim.o -o bin\acg-pdl.exe -static -static-libgfortran -static-libgcc -Wl,--stack,16777216 -lws2_32
if errorlevel 1 goto :fail

if not exist "%OUT_DIR%" mkdir "%OUT_DIR%"
copy /Y bin\acg-pdl.exe "%OUT_DIR%\acg-pdl.exe" >nul
copy /Y bin\acg-server.exe "%OUT_DIR%\acg-server.exe" >nul
copy /Y client\pdl-config.conf.example "%OUT_DIR%\pdl-config.conf.example" >nul

echo [ACG ERP] Binari Windows Fortran pronti in %OUT_DIR%
popd >nul
exit /b 0

:fail
echo [ERRORE] Compilazione Fortran Windows fallita.
popd >nul
exit /b 1
