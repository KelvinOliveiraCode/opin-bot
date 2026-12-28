# Gera o pacote da release do Windows em dist\OPIN-BOT-windows.zip.
# O zip fica "plano": OPIN BOT.exe e server.mjs na raiz, com Node e Pi embutidos em
# runtime\node e runtime\pi. Nada de .git, data/, config.json, dist/ ou tests vai para o pacote.
# Recompila o launcher antes e confere que os arquivos obrigatorios existem.

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root "dist"
$zip = Join-Path $dist "OPIN-BOT-windows.zip"
$exe = Join-Path $root "OPIN BOT.exe"
$stage = Join-Path $env:TEMP ("opin-bot-release-" + [Guid]::NewGuid().ToString("N"))

# Trava contra dois empacotamentos ao mesmo tempo: o zip e unico e o tar falha
# se outro build o estiver escrevendo. Lock de pid morto e ignorado.
$lockFile = Join-Path $root ".package.lock"
if (Test-Path -LiteralPath $lockFile) {
  $holderText = Get-Content -LiteralPath $lockFile -ErrorAction SilentlyContinue | Select-Object -First 1
  $holderPid = 0
  if ([int]::TryParse([string]$holderText, [ref]$holderPid)) {
    $alive = $false
    try { $null = Get-Process -Id $holderPid -ErrorAction Stop; $alive = $true } catch { $alive = $false }
    if ($alive) { throw "Outro package-release.ps1 ainda esta rodando (pid $holderPid). Aguarde terminar antes de empacotar de novo." }
  }
}
Set-Content -LiteralPath $lockFile -Value $PID

$buildLauncher = Join-Path $PSScriptRoot "build-launcher.ps1"
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot "launcher\OpinBotLauncher.cs")) {
  & $buildLauncher
  if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o launcher." }
}
if (-not (Test-Path -LiteralPath $exe)) {
  throw "OPIN BOT.exe nao encontrado em $exe"
}

$nodeCandidates = New-Object System.Collections.Generic.List[string]
if ($env:OPIN_NODE_EXE) { $nodeCandidates.Add($env:OPIN_NODE_EXE) }
$nodeCandidates.Add((Join-Path $root "runtime\node\node.exe"))
if ($env:ProgramFiles) { $nodeCandidates.Add((Join-Path $env:ProgramFiles "nodejs\node.exe")) }
if (${env:ProgramFiles(x86)}) { $nodeCandidates.Add((Join-Path ${env:ProgramFiles(x86)} "nodejs\node.exe")) }
$nodeCmd = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($nodeCmd) { $nodeCandidates.Add($nodeCmd.Source) }
$nodeSource = $null
foreach ($candidate in $nodeCandidates) {
  if ($candidate -and (Test-Path -LiteralPath $candidate)) { $nodeSource = $candidate; break }
}
if (-not $nodeSource) {
  throw "node.exe nao encontrado para embutir no pacote. Instale o Node 22 ou superior ou defina OPIN_NODE_EXE."
}

$piCandidates = New-Object System.Collections.Generic.List[string]
if ($env:OPIN_PI_DIR) { $piCandidates.Add($env:OPIN_PI_DIR) }
$piCandidates.Add((Join-Path $root "runtime\pi"))
if ($env:APPDATA) { $piCandidates.Add((Join-Path $env:APPDATA "npm\node_modules\@earendil-works\pi-coding-agent")) }
$piSource = $null
foreach ($candidate in $piCandidates) {
  if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate "dist\bundle\cli.js"))) { $piSource = $candidate; break }
}
if (-not $piSource) {
  throw "Pi Coding Agent nao encontrado para embutir no pacote. Instale com npm install -g @earendil-works/pi-coding-agent ou defina OPIN_PI_DIR."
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

  # Node portatil: o launcher, o start-hidden e o watchdog preferem runtime\node\node.exe.
  $runtimeNode = Join-Path $stage "runtime\node"
  New-Item -ItemType Directory -Force -Path $runtimeNode | Out-Null
  Copy-Item -LiteralPath $nodeSource -Destination (Join-Path $runtimeNode "node.exe") -Force
  $nodeDir = Split-Path -Parent $nodeSource
  foreach ($lic in @("LICENSE", "LICENSE.md", "LICENSE.txt")) {
    $licPath = Join-Path $nodeDir $lic
    if (Test-Path -LiteralPath $licPath) {
      Copy-Item -LiteralPath $licPath -Destination (Join-Path $runtimeNode $lic) -Force
      break
    }
  }

  # Pi portatil: lib/pi.mjs procura runtime\pi\dist\bundle\cli.js antes do Pi global.
  # docs, examples, schemas e CHANGELOG ficam de fora; dist, node_modules e package.json entram.
  $runtimePi = Join-Path $stage "runtime\pi"
  New-Item -ItemType Directory -Force -Path $runtimePi | Out-Null
  & robocopy $piSource $runtimePi /E /XD docs examples schemas /XF CHANGELOG.md /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -gt 7) { throw "Falha ao copiar o Pi para o pacote (robocopy $LASTEXITCODE)." }

  # data/, config.json, logs e qualquer .exe extra nunca entram no pacote.
  Get-ChildItem -LiteralPath $stage -Recurse -Filter "*.log" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
  foreach ($bad in @("data", "config.json", "dist", ".git")) {
    $p = Join-Path $stage $bad
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force }
  }

  foreach ($required in @(
    "OPIN BOT.exe",
    "server.mjs",
    "lib\pi.mjs",
    "scripts\browser-relay.mjs",
    "runtime\node\node.exe",
    "runtime\pi\dist\bundle\cli.js",
    "runtime\pi\package.json"
  )) {
    if (-not (Test-Path -LiteralPath (Join-Path $stage $required))) {
      throw "Pacote incompleto: $required nao foi parar no stage."
    }
  }

  New-Item -ItemType Directory -Force -Path $dist | Out-Null
  if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
  # bsdtar comprime o pacote em menos de metade do tempo do Compress-Archive.
  $tar = Join-Path $env:WINDIR "System32\tar.exe"
  if (Test-Path -LiteralPath $tar) {
    Push-Location $stage
    try {
      & $tar -a -c -f $zip *
      if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar o zip com tar.exe (codigo $LASTEXITCODE)." }
    } finally {
      Pop-Location
    }
  } else {
    Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip -CompressionLevel Optimal
  }

  $size = (Get-Item -LiteralPath $zip).Length
  Write-Output ("Pacote criado em {0} ({1:N0} bytes)" -f $zip, $size)
  Write-Output ("Node embutido: {0}" -f $nodeSource)
  Write-Output ("Pi embutido: {0}" -f $piSource)
} finally {
  if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $lockFile -Force -ErrorAction SilentlyContinue
}
