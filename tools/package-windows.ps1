# Builds the Windows release: one executable, whose interface opens in the browser.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
New-Item -ItemType Directory -Force dist/recuva | Out-Null
$env:RUSTFLAGS = "-C target-feature=+crt-static"
cargo build --release
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Copy-Item target/release/recuva.exe, README.md, LICENSE dist/recuva/
Compress-Archive -Force -Path dist/recuva -DestinationPath dist/recuva-windows-x64.zip
Remove-Item -Recurse dist/recuva
Get-ChildItem dist
