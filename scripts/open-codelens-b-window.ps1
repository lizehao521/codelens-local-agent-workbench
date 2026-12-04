$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'start-codelens-b.ps1'
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-ExecutionPolicy', 'Bypass', '-File', $script) -WorkingDirectory (Split-Path $PSScriptRoot -Parent)
Write-Host "[Codelens] B window requested: $script"