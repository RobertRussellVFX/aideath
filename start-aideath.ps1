# start-aideath.ps1 - one-command launcher for AIDeath (Windows / llama.cpp + llama3.2)
#
# Starts the model server, builds the client, and starts the game server cleanly,
# killing any stale processes first so you never hit "EADDRINUSE: port 3001 in use".
# For internet play, run .\tunnel-aideath.ps1 in a SEPARATE terminal afterwards.
#
# Usage:   powershell -ExecutionPolicy Bypass -File .\start-aideath.ps1
# Stop everything with:   .\stop-aideath.ps1

$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot
$LlamaPort = 8080
$GamePort  = 3001

# --- locate llama-server.exe (winget install; wildcard survives version bumps) ---
$LlamaExe = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\ggml.llamacpp_*\llama-server.exe" -ErrorAction SilentlyContinue |
  Select-Object -First 1 -ExpandProperty FullName
if (-not $LlamaExe) { Write-Error "llama-server.exe not found. Install with: winget install ggml.llamacpp"; exit 1 }

# --- resolve the judge model GGUF ---
# Primary: Llama-3.2-3B-Instruct-uncensored Q4_K_M (Hugging Face cache) - small,
# fast (fits the 4GB GPU), non-thinking, uncensored. Fallback: Ollama's llama3.2.
function Resolve-Model {
  $hf = "$env:USERPROFILE\.cache\huggingface\hub\models--bartowski--Llama-3.2-3B-Instruct-uncensored-GGUF"
  if (Test-Path $hf) {
    $g = Get-ChildItem $hf -Recurse -File -Filter '*Q4_K_M*.gguf' -ErrorAction SilentlyContinue |
      Where-Object { $_.Length -gt 1GB } | Select-Object -First 1 -ExpandProperty FullName
    if ($g) { return $g }
  }
  # Fallback: llama3.2 from Ollama storage.
  $manifest = "$env:USERPROFILE\.ollama\models\manifests\registry.ollama.ai\library\llama3.2\latest"
  $blobsDir = "$env:USERPROFILE\.ollama\models\blobs"
  if (Test-Path $manifest) {
    $j = Get-Content $manifest -Raw | ConvertFrom-Json
    $layer = $j.layers | Where-Object { $_.mediaType -eq 'application/vnd.ollama.image.model' } | Select-Object -First 1
    if ($layer) {
      $file = Join-Path $blobsDir ($layer.digest -replace ':', '-')
      if (Test-Path $file) { return $file }
    }
  }
  return $null
}
$ModelBlob = Resolve-Model
if (-not $ModelBlob) { Write-Error "No judge model found. Finish downloading Llama-3.2-3B-Instruct-uncensored (Q4_K_M), or run: ollama pull llama3.2"; exit 1 }

# --- stop anything that would collide ---
Write-Host "Stopping stale llama/game processes..." -ForegroundColor Yellow
Get-Process llama-server, llama-cli -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
foreach ($p in @($LlamaPort, $GamePort)) {
  Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
Start-Sleep -Seconds 2

# --- start llama-server (pinned to the RTX, single slot, full GPU offload) ---
Write-Host "Starting llama-server on :$LlamaPort ..." -ForegroundColor Cyan
Write-Host "  model: $ModelBlob"
$env:GGML_VK_VISIBLE_DEVICES = "0"   # use the RTX 3050, ignore the slow Intel iGPU
Start-Process -FilePath $LlamaExe -ArgumentList @(
  '-m', $ModelBlob, '-c', '4096', '--port', "$LlamaPort", '-ngl', '99', '-np', '1'
) -WindowStyle Minimized

# --- wait until the model endpoint answers ---
Write-Host -NoNewline "Waiting for the model to load"
$ok = $false
foreach ($i in 1..40) {
  try { if ((Invoke-WebRequest "http://localhost:$LlamaPort/v1/models" -TimeoutSec 3 -UseBasicParsing).StatusCode -eq 200) { $ok = $true; break } } catch {}
  Write-Host -NoNewline "."
  Start-Sleep -Seconds 2
}
Write-Host ""
if (-not $ok) { Write-Error "llama-server did not come up on :$LlamaPort"; exit 1 }
Write-Host "Model is up." -ForegroundColor Green

# --- build the client (single-origin: the server serves it on $GamePort) ---
Write-Host "Building client..." -ForegroundColor Cyan
Push-Location $repo
npm run build
$buildOk = ($LASTEXITCODE -eq 0)
Pop-Location
if (-not $buildOk) { Write-Error "Client build failed."; exit 1 }

# --- start the game server in its own window (production = single origin, CORS open for tunnels) ---
Write-Host "Starting game server on :$GamePort ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList @(
  '-NoExit', '-Command', "Set-Location '$repo\server'; `$env:NODE_ENV='production'; node server.js"
)

# wait until the game server is actually listening
Write-Host -NoNewline "Waiting for game server"
$gameOk = $false
foreach ($i in 1..20) {
  try { if ((Invoke-WebRequest "http://localhost:$GamePort/health" -TimeoutSec 3 -UseBasicParsing).StatusCode -eq 200) { $gameOk = $true; break } } catch {}
  Write-Host -NoNewline "."
  Start-Sleep -Seconds 1
}
Write-Host ""
if (-not $gameOk) { Write-Warning "Game server didn't answer on :$GamePort yet; check its window." }

Write-Host ""
Write-Host "AIDeath is ready:" -ForegroundColor Green
Write-Host "  Play locally : http://localhost:$GamePort" -ForegroundColor Green
Write-Host "  Model server : http://localhost:$LlamaPort"
Write-Host "  Health check : http://localhost:$GamePort/health"
Write-Host ""
Write-Host "Play with friends over the internet (run in a SEPARATE terminal):" -ForegroundColor Yellow
Write-Host "  .\tunnel-aideath.ps1"
Write-Host "  ...then share the https URL it prints. They open it, enter a name, join with the room code."
Write-Host ""
Write-Host "Stop everything with:  .\stop-aideath.ps1"
Write-Host "(Only need 'npm run dev' on :5173 if you're editing the code.)" -ForegroundColor DarkGray
