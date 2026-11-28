Set objShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
strDir = fso.GetParentFolderName(WScript.ScriptFullName)
strNode = "node.exe"
strScript = strDir & "\update-codex-usage.mjs"
strCmd = """" & strNode & """ """ & strScript & """"
objShell.Run strCmd, 0, False
