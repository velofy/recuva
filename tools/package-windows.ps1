# Builds the Windows release: the command line tool and, if it is there, the app.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
New-Item -ItemType Directory -Force dist/recuva | Out-Null
$env:RUSTFLAGS = "-C target-feature=+crt-static"
cargo build --release
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Copy-Item target/release/recuva.exe, README.md, LICENSE dist/recuva/
if (Test-Path desktop/Cargo.toml) {
  cargo build --release --manifest-path desktop/Cargo.toml
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
  Get-ChildItem desktop/target/release/*.exe | Copy-Item -Destination dist/recuva/
}
Compress-Archive -Force -Path dist/recuva -DestinationPath dist/recuva-windows-x64.zip
Remove-Item -Recurse dist/recuva
Get-ChildItem dist
