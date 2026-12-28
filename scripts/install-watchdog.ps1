# Registra a tarefa "OPINBOT Watchdog" no Agendador do Windows.
# Idempotente: remove antes de criar, para reaplicar sem erro.
# Roda no logon e a cada 5 minutos, sob o usuario atual, sem admin.

$ErrorActionPreference = "Stop"

$taskName = "OPINBOT Watchdog"
$watchdog = Join-Path $PSScriptRoot "watchdog.ps1"
$wrapper = Join-Path $PSScriptRoot "watchdog-hidden.vbs"

if (-not (Test-Path -LiteralPath $watchdog)) {
  throw "watchdog.ps1 nao encontrado em $watchdog"
}
if (-not (Test-Path -LiteralPath $wrapper)) {
  throw "watchdog-hidden.vbs nao encontrado em $wrapper"
}

# wscript nao tem console, entao a tarefa nao pisca janela a cada 5 minutos.
$action = New-ScheduledTaskAction `
  -Execute "wscript.exe" `
  -Argument "//B //NoLogo `"$wrapper`""

$triggers = @(
  (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"),
  # Duracao explicita e longa: sem ela o Agendador nao repete indefinidamente.
  (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650))
)

$principal = New-ScheduledTaskPrincipal `
  -UserId "$env:USERDOMAIN\$env:USERNAME" `
  -LogonType Interactive `
  -RunLevel Limited

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -Hidden `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 2)

try {
  $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($existing) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output "Tarefa anterior removida."
  }
} catch {
  Write-Output "Aviso: nao consegui remover a tarefa anterior: $($_.Exception.Message)"
}

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $triggers `
  -Principal $principal `
  -Settings $settings `
  -Description "Mantem o OPIN BOT no ar: checa api/state e sobe o servidor se cair." | Out-Null

$inFolder = Join-Path $env:WINDIR "System32\Tasks\$taskName"
Write-Output "Tarefa registrada: $taskName"
Write-Output "Pasta de tarefas: $inFolder"
Write-Output "Script: $watchdog"
Write-Output "Gatilhos: no logon e a cada 5 minutos."
