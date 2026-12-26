$ErrorActionPreference = "SilentlyContinue"
$startup = [Environment]::GetFolderPath("Startup")
$target = Join-Path $startup "opin-bot.vbs"
if (Test-Path -LiteralPath $target) {
  Remove-Item -LiteralPath $target -Force
  Write-Output "Inicio automatico removido de $target"
} else {
  Write-Output "Nada para remover: $target nao existia"
}
