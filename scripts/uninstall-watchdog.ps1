# Remove a tarefa "OPINBOT Watchdog". Sem falhar se ela nao existir.

$ErrorActionPreference = "Continue"

$taskName = "OPINBOT Watchdog"

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue

if (-not $existing) {
  Write-Output "Nada para remover: a tarefa '$taskName' nao estava registrada."
  exit 0
}

try {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
  Write-Output "Tarefa removida: $taskName"
  exit 0
} catch {
  Write-Output "Falha ao remover a tarefa '$taskName': $($_.Exception.Message)"
  exit 1
}
