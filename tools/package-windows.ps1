# Builds the Windows release: the app with its own window, and the command line tool that it starts.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
New-Item -ItemType Directory -Force dist/recuva | Out-Null
$env:RUSTFLAGS = "-C target-feature=+crt-static"
cargo build --release
if ($LASTEXITCODE) { exit $LASTEXITCODE }
cargo build --release --manifest-path desktop/Cargo.toml
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Copy-Item target/release/recuva.exe, README.md, LICENSE dist/recuva/
Copy-Item desktop/target/release/recuva-desktop.exe "dist/recuva/Recuva App.exe"
Compress-Archive -Force -Path dist/recuva -DestinationPath dist/recuva-windows-x64.zip
Remove-Item -Recurse dist/recuva
Get-ChildItem dist
