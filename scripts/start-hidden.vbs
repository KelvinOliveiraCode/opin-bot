Option Explicit

Dim fso, shell, scriptDir, rootDir, dataDir, logFile, nodeExe
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(scriptDir)

' data\ guarda o log; cria se ainda nao existir.
dataDir = fso.BuildPath(rootDir, "data")
If Not fso.FolderExists(dataDir) Then fso.CreateFolder dataDir
logFile = fso.BuildPath(dataDir, "server.log")

nodeExe = ResolveNode(fso, shell, rootDir)

If nodeExe = "" Then
  AppendLine fso, logFile, Now & "  start-hidden.vbs: node.exe nao encontrado em runtime\node, no PATH nem em Program Files"
  WScript.Quit 1
End If

' cmd /c so serve de canal: junta stdout e stderr no mesmo arquivo em append.
' node.exe direto nao aceita redirect, por isso o cmd no meio. Aspas via Chr(34).
Dim cmdLine, q, serverPath
q = Chr(34)
serverPath = fso.BuildPath(rootDir, "server.mjs")
cmdLine = "cmd /c " & q & q & nodeExe & q & " " & q & serverPath & q & " >> " & q & logFile & q & " 2>&1" & q

' 0 = janela oculta, False = nao esperar (segue detached).
shell.CurrentDirectory = rootDir
shell.Run cmdLine, 0, False

Function ResolveNode(f, sh, root)
  Dim pathEnv, parts, i, candidate, full
  full = f.BuildPath(root, "runtime\node\node.exe")
  If f.FileExists(full) Then
    ResolveNode = full
    Exit Function
  End If
  pathEnv = sh.ExpandEnvironmentStrings("%PATH%")
  parts = Split(pathEnv, ";")
  For i = 0 To UBound(parts)
    candidate = StripQuotes(Trim(parts(i)))
    If Len(candidate) > 0 Then
      full = f.BuildPath(candidate, "node.exe")
      If f.FileExists(full) Then
        ResolveNode = full
        Exit Function
      End If
    End If
  Next
  candidate = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"
  If f.FileExists(candidate) Then
    ResolveNode = candidate
    Exit Function
  End If
  candidate = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\nodejs\node.exe"
  If f.FileExists(candidate) Then
    ResolveNode = candidate
    Exit Function
  End If
  ResolveNode = ""
End Function

Function StripQuotes(s)
  StripQuotes = s
  If Len(s) > 1 Then
    If Left(s, 1) = Chr(34) Then
      If Right(s, 1) = Chr(34) Then StripQuotes = Mid(s, 2, Len(s) - 2)
    End If
  End If
End Function

Sub AppendLine(f, path, text)
  On Error Resume Next
  f.OpenTextFile(path, 8, True).WriteLine text
  On Error GoTo 0
End Sub
