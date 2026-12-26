$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $PSScriptRoot "launcher\OpinBotLauncher.cs"
$out = Join-Path $root "OPIN BOT.exe"
if ($args.Count -ge 1 -and $args[0]) {
  $out = [System.IO.Path]::GetFullPath([string]$args[0])
}
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
  $csc = Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe"
}
if (-not (Test-Path $csc)) {
  throw "Compilador C# do .NET Framework 4 não encontrado."
}
$outDir = Split-Path -Parent $out
if ($outDir) {
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}
& $csc /nologo /codepage:65001 /target:winexe /optimize+ "/r:System.Windows.Forms.dll" "/out:$out" $source
if ($LASTEXITCODE -ne 0) {
  throw "Falha ao compilar o launcher (código $LASTEXITCODE)."
}
Write-Output "Executável criado em $out"
