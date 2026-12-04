$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$server = Join-Path $root 'server'
$workspace = Join-Path $server 'workspace'
New-Item -ItemType Directory -Force -Path $workspace | Out-Null
$instance = Join-Path $PSScriptRoot 'start-codelens-instance.ps1'

$common = @('-NoExit', '-ExecutionPolicy', 'Bypass', '-File', $instance)
$dbA = Join-Path $server 'data\codelens.db'
$dbB = Join-Path $server 'data\codelens-b.db'

$argsA = $common + @('-Port', '8080', '-Model', 'group/group-2', '-DbPath', $dbA, '-SandboxRoot', $server)
$argsB = $common + @('-Port', '8081', '-Model', 'group/group', '-DbPath', $dbB, '-SandboxRoot', $workspace)

Start-Process -FilePath 'powershell.exe' -ArgumentList $argsA -WorkingDirectory $root
Start-Process -FilePath 'powershell.exe' -ArgumentList $argsB -WorkingDirectory $root
Write-Host '[Codelens] dual windows launched: 8080=group/group-2 (A), 8081=group/group (B)'