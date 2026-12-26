$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath("Startup")
$target = Join-Path $startup "opin-bot.vbs"
$hidden = Join-Path $root "scripts\start-hidden.vbs"
if (-not (Test-Path -LiteralPath $hidden)) {
  throw "start-hidden.vbs nao encontrado em $hidden"
}
# O atalho chama o start-hidden.vbs do proprio projeto, que resolve o node (PATH ou Program Files),
# grava o log em data\server.log e nao depende de caminho fixo desta maquina.
$escapedHidden = $hidden.Replace('"', '""')
$content = @"
Set shell = CreateObject("WScript.Shell")
shell.Run "wscript.exe ""$escapedHidden""", 0, False
"@
Set-Content -LiteralPath $target -Value $content -Encoding ASCII
Write-Output "Inicio automatico instalado em $target"
