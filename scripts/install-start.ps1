$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath("Startup")
$target = Join-Path $startup "opin-bot.vbs"
$escapedRoot = $root.Replace('"', '""')
$content = @"
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "$escapedRoot"
shell.Run "node server.mjs", 0, False
"@
Set-Content -LiteralPath $target -Value $content -Encoding ASCII
Write-Output "Inicio automatico instalado em $target"
