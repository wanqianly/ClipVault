Set objShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
objShell.CurrentDirectory = scriptDir
nodeBin = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeBin) Then nodeBin = "node.exe"
objShell.Run """" & nodeBin & """ """ & scriptDir & "\launcher.mjs""", 0, False
