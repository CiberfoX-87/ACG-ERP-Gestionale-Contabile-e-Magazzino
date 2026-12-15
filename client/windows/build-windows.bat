@echo off
setlocal enabledelayedexpansion

REM Script di compilazione client nativo ACG ERP PDL (acg-pdl.exe) per Windows MSVC
set "ACTION=%~1"
set "CONFIG=%~2"
set "ARCH=%~3"

if "%ACTION%"=="" set "ACTION=build"
if "%CONFIG%"=="" set "CONFIG=Release"
if "%ARCH%"=="" set "ARCH=x64"

set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "CLIENT_DIR=%%~fI"

if /I "%ARCH%"=="ARM64" (
    set "RUST_TARGET=aarch64-pc-windows-msvc"
) else (
    set "RUST_TARGET=x86_64-pc-windows-msvc"
)

if /I "%CONFIG%"=="Debug" (
    set "CARGO_FLAGS="
    set "PROFILE_DIR=debug"
) else (
    set "CARGO_FLAGS=--release"
    set "PROFILE_DIR=release"
)

set "OUT_DIR=%SCRIPT_DIR%bin\%CONFIG%-%ARCH%"

where cargo >nul 2>&1
if errorlevel 1 (
    echo [ERRORE] Toolchain Rust 'cargo' non trovata nel PATH.
    echo Installare rustup-init.exe da https://rustup.rs/ con Microsoft Visual C++ Build Tools.
    exit /b 1
)

pushd "%CLIENT_DIR%" >nul

if /I "%ACTION%"=="clean" (
    cargo clean
    if exist "%OUT_DIR%" rmdir /s /q "%OUT_DIR%"
    popd >nul
    exit /b 0
)

if /I "%ACTION%"=="test" (
    cargo test --workspace --target %RUST_TARGET%
    set "EC=!errorlevel!"
    popd >nul
    exit /b !EC!
)

if /I "%ACTION%"=="rebuild" (
    cargo clean -p acg-pdl-client -p acg-shared
)

echo [ACG ERP] Compilazione client PDL (%CONFIG% / %ARCH% / %RUST_TARGET%)...
cargo build %CARGO_FLAGS% --target %RUST_TARGET%
if errorlevel 1 (
    echo [ERRORE] Compilazione Cargo fallita. Verificare Visual Studio C++ Build Tools (link.exe) e target %RUST_TARGET%.
    popd >nul
    exit /b 1
)

if not exist "%OUT_DIR%" mkdir "%OUT_DIR%"
copy /Y "%CLIENT_DIR%\target\%RUST_TARGET%\%PROFILE_DIR%\acg-pdl.exe" "%OUT_DIR%\acg-pdl.exe" >nul
copy /Y "%CLIENT_DIR%\pdl-config.toml.example" "%OUT_DIR%\pdl-config.toml.example" >nul

echo [ACG ERP] Binario pronto: %OUT_DIR%\acg-pdl.exe
popd >nul
exit /b 0
