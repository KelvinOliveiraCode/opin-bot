# Gera o pacote da release do Windows em dist\OPIN-BOT-windows.zip.
# O zip fica "plano": OPIN BOT.exe e server.mjs na raiz. Nada de .git, data/,
# config.json, dist/ ou tests vai para o pacote. Recompila o launcher antes.

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root "dist"
$zip = Join-Path $dist "OPIN-BOT-windows.zip"
$exe = Join-Path $root "OPIN BOT.exe"
$stage = Join-Path $env:TEMP ("opin-bot-release-" + [Guid]::NewGuid().ToString("N"))

$buildLauncher = Join-Path $PSScriptRoot "build-launcher.ps1"
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot "launcher\OpinBotLauncher.cs")) {
  & $buildLauncher
  if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o launcher." }
}
if (-not (Test-Path -LiteralPath $exe)) {
  throw "OPIN BOT.exe nao encontrado em $exe"
}

$include = @(
  "OPIN BOT.exe",
  "server.mjs",
  "package.json",
  "README.md",
  "README.en.md",
  "lib",
  "public",
  "scripts"
)

try {
  New-Item -ItemType Directory -Force -Path $stage | Out-Null
  foreach ($item in $include) {
    $src = Join-Path $root $item
    if (-not (Test-Path -LiteralPath $src)) { continue }
    if ((Get-Item -LiteralPath $src).PSIsContainer) {
      Copy-Item -LiteralPath $src -Destination (Join-Path $stage $item) -Recurse -Force
    } else {
      Copy-Item -LiteralPath $src -Destination (Join-Path $stage $item) -Force
    }
  }
  # data/, config.json, logs e qualquer .exe extra nunca entram no pacote.
  Get-ChildItem -LiteralPath $stage -Recurse -Filter "*.log" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
  foreach ($bad in @("data", "config.json", "dist", ".git")) {
    $p = Join-Path $stage $bad
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force }
  }

  New-Item -ItemType Directory -Force -Path $dist | Out-Null
  if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
  Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip -CompressionLevel Optimal

  $size = (Get-Item -LiteralPath $zip).Length
  Write-Output ("Pacote criado em {0} ({1:N0} bytes)" -f $zip, $size)
} finally {
  if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue }
}
