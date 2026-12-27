# Verifica a saude do servidor e sobe uma instancia se ela nao existir.
# Roda a cada 5 minutos via tarefa agendada; precisa ser seguro rodar varias vezes.

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root "data"
$logFile = Join-Path $dataDir "watchdog.log"
if (-not (Test-Path -LiteralPath $dataDir)) {
  New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
}

function Write-Log([string]$text) {
  $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $text
  Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
}

function Get-Port {
  $configPath = Join-Path $root "config.json"
  $fallback = 4780
  if (-not (Test-Path -LiteralPath $configPath)) { return $fallback }
  try {
    $text = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8
  } catch {
    return $fallback
  }
  $m = [regex]::Match($text, '"port"\s*:\s*(\d+)')
  if ($m.Success) {
    $port = 0
    if ([int]::TryParse($m.Groups[1].Value, [ref]$port) -and $port -gt 0 -and $port -lt 65536) {
      return $port
    }
  }
  return $fallback
}

function Test-ServerUp([int]$port) {
  $url = "http://127.0.0.1:$port/api/state"
  try {
    $request = [System.Net.WebRequest]::Create($url)
    $request.Method = "GET"
    $request.Timeout = 900
    $request.Proxy = $null
    # Timeout de leitura/escrita nao existe em WebRequest base; polling fica curto.
    $response = $request.GetResponse()
    $code = [int]$response.StatusCode
    $response.Close()
    return ($code -eq 200)
  } catch [System.Net.WebException] {
    # 401 ou 403 significam servidor no ar (acesso remoto ativo): nao subir outra instancia.
    if ($_.Exception.Response) {
      try {
        $code = [int]$_.Exception.Response.StatusCode
        return ($code -eq 401 -or $code -eq 403)
      } catch {
        return $false
      }
    }
    return $false
  } catch {
    return $false
  }
}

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

$port = Get-Port

if (Test-ServerUp $port) {
  # Ja esta no ar: nao faz nada, nao duplica.
  exit 0
}

# Recheca logo antes de subir: a janela entre o teste e o start pode ter sido
# coberta por outro processo (logon + tarefa agendada ao mesmo tempo).
if (Test-ServerUp $port) { exit 0 }

$node = Resolve-Node
if (-not $node) {
  Write-Log "node.exe nao encontrado no PATH nem em Program Files; servidor nao iniciado (porta $port)."
  exit 1
}

try {
  Start-Process -FilePath $node -ArgumentList "server.mjs" -WorkingDirectory $root -WindowStyle Hidden | Out-Null
  Write-Log "Servidor nao respondia na porta $port; node iniciado ($node)."
  exit 0
} catch {
  Write-Log "Falha ao iniciar o servidor na porta ${port}: $($_.Exception.Message)"
  exit 1
}
