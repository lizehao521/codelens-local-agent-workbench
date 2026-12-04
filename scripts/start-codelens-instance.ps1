param(
  [Parameter(Mandatory = $true)][int]$Port,
  [Parameter(Mandatory = $true)][string]$Model,
  [Parameter(Mandatory = $true)][string]$DbPath,
  [Parameter(Mandatory = $true)][string]$SandboxRoot
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$server = Join-Path $root 'server'
$logDir = Join-Path $server 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "codelens-$Port.log"

$env:PORT = "$Port"
$env:SANDBOX_ROOT = $SandboxRoot
$env:AGENT_DB_PATH = $DbPath
$env:LLM_SERVER_API_KEY = 'magpie'
$env:TRIAL_PROVIDER = 'custom'
$env:TRIAL_MODEL = $Model
$env:TRIAL_BASE_URL = 'http://127.0.0.1:3425/v1'
$env:MODEL_SOURCE_URL = 'http://127.0.0.1:3425/v1/models'
$env:MODEL_SOURCE_FORMAT = 'openai'
$env:MODEL_SOURCE_ALLOW_PRIVATE = 'true'
$env:RSI_SCHEDULER_ENABLED = 'false'
$env:NODE_TLS_REJECT_UNAUTHORIZED = '1'

Set-Location -LiteralPath $server
Write-Host "[Codelens] port=$Port model=$Model"
Write-Host "[Codelens] db=$DbPath sandbox=$SandboxRoot"
Write-Host "[Codelens] upstream=http://127.0.0.1:3425/v1 key=magpie log=$log"
$tsx = Join-Path $server 'node_modules\tsx\dist\cli.mjs'
$ErrorActionPreference = 'Continue'
& node --no-warnings $tsx src/app.ts 2>&1 | Tee-Object -FilePath $log -Append