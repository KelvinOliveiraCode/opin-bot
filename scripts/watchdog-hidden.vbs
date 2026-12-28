Option Explicit

' Roda o watchdog sem console: wscript nao tem janela, e o PowerShell
' arranca com estilo 0 (oculto). A tarefa agendada chama este arquivo.
Dim fso, shell, dir, script, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
script = fso.BuildPath(dir, "watchdog.ps1")
cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File " & Chr(34) & script & Chr(34)
' 0 = janela oculta; True = esperar terminar (o Agendador limita a 2 min).
shell.Run cmd, 0, True
