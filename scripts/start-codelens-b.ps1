$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$server = Join-Path $root 'server'
$workspace = Join-Path $server 'workspace'
$logDir = Join-Path $server 'logs'
New-Item -ItemType Directory -Force -Path $workspace, $logDir | Out-Null
$log = Join-Path $logDir 'codelens-8081.log'

$env:PORT = '8081'
$env:SANDBOX_ROOT = $workspace
$env:AGENT_DB_PATH = (Join-Path $server 'data\codelens-b.db')
$env:LLM_SERVER_API_KEY = 'magpie'
$env:TRIAL_PROVIDER = 'custom'
$env:TRIAL_MODEL = 'group/group'
$env:TRIAL_BASE_URL = 'http://127.0.0.1:3425/v1'
$env:MODEL_SOURCE_URL = 'http://127.0.0.1:3425/v1/models'
$env:MODEL_SOURCE_FORMAT = 'openai'
$env:MODEL_SOURCE_ALLOW_PRIVATE = 'true'
$env:RSI_SCHEDULER_ENABLED = 'false'
$env:NODE_TLS_REJECT_UNAUTHORIZED = '1'

Set-Location -LiteralPath $server
Write-Host '[Codelens B] 8081 / group/group / magpie@3425'
Write-Host "[Codelens B] sandbox=$workspace db=$env:AGENT_DB_PATH log=$log"
$ErrorActionPreference = 'Continue'
& node --no-warnings (Join-Path $server 'node_modules\tsx\dist\cli.mjs') src/app.ts 2>&1 | Tee-Object -FilePath $log -Append