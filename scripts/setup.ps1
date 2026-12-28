# Prepara o OPIN BOT em qualquer Windows: confere Node 22 ou superior, procura o Pi,
# gera config.json com os padroes na primeira vez e mostra o proximo passo.
# Nao instala nada, nao sobe o servidor e nao mexe em config.json existente.

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot

function Resolve-Node {
  $bundled = Join-Path $root "runtime\node\node.exe"
  if (Test-Path -LiteralPath $bundled) { return $bundled }
  $cmd = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  $candidates = @(
    (Join-Path $env:ProgramFiles "nodejs\node.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "nodejs\node.exe")
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c)) { return $c }
  }
  return $null
}

function Resolve-Pi {
  $override = $env:PI_BIN
  if ($override -and (Test-Path -LiteralPath $override)) { return $override }
  $bundledPi = Join-Path $root "runtime\pi\dist\bundle\cli.js"
  if (Test-Path -LiteralPath $bundledPi) { return $bundledPi }
  if ($env:APPDATA) {
    $bundle = Join-Path $env:APPDATA "npm\node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js"
    if (Test-Path -LiteralPath $bundle) { return $bundle }
    $shim = Join-Path $env:APPDATA "npm\pi.cmd"
    if (Test-Path -LiteralPath $shim) { return $shim }
  }
  $cmd = Get-Command pi -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  return $null
}

$node = Resolve-Node
if (-not $node) {
  Write-Output "Node.js nao encontrado. Instale o Node 22 ou mais recente em https://nodejs.org e rode este script de novo."
  exit 1
}

$nodeVersion = (& $node --version).Trim()
$major = 0
if ($nodeVersion -match '^v(\d+)') { $major = [int]$Matches[1] }
if ($major -lt 22) {
  Write-Output "Node.js $nodeVersion encontrado, mas o OPIN BOT pede 22 ou mais recente. Atualize em https://nodejs.org."
  exit 1
}
Write-Output "Node.js $nodeVersion em $node"

$pi = Resolve-Pi
if (-not $pi) {
  Write-Output "Pi Coding Agent nao encontrado. Instale com: npm install -g @earendil-works/pi-coding-agent"
  Write-Output "Se o Pi ja estiver instalado em outro lugar, defina PI_BIN com o caminho do cli.js."
} else {
  Write-Output "Pi encontrado em $pi"
}

$configPath = Join-Path $root "config.json"
if (Test-Path -LiteralPath $configPath) {
  Write-Output "config.json ja existe e foi preservado."
} else {
  Push-Location $root
  try {
    & $node --input-type=module -e "import('./lib/config.mjs').then((m) => { m.loadConfig('config.json'); console.log('config.json criado com os padroes.'); })"
    if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar config.json." }
  } finally {
    Pop-Location
  }
}

Write-Output ""
Write-Output "Proximo passo:"
Write-Output "  node server.mjs"
Write-Output "Depois abra http://127.0.0.1:4780 e escolha provider e modelo em Configuracoes, Modelos."
Write-Output "O padrao usa o provider nvidia (NVIDIA NIM): registre a sua chave NIM em Configuracoes, Provedores antes do primeiro chat."
Write-Output "O config.json guarda o padrao; o login do provider fica no Pi (fora desta pasta)."
