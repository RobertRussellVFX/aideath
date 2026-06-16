# stop-aideath.ps1 - stop AIDeath's model server, game server, and tunnel.
# Usage:  powershell -ExecutionPolicy Bypass -File .\stop-aideath.ps1

$LlamaPort = 8080
$GamePort  = 3001

Write-Host "Stopping llama-server and tunnel..." -ForegroundColor Yellow
Get-Process llama-server, llama-cli, cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

Write-Host "Freeing game/model ports..." -ForegroundColor Yellow
foreach ($p in @($LlamaPort, $GamePort)) {
  Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}

Start-Sleep -Seconds 1
$llama = (Get-NetTCPConnection -LocalPort $LlamaPort -State Listen -ErrorAction SilentlyContinue | Measure-Object).Count
$game  = (Get-NetTCPConnection -LocalPort $GamePort  -State Listen -ErrorAction SilentlyContinue | Measure-Object).Count
Write-Host "Done. Listeners remaining -> model $LlamaPort : $llama   game $GamePort : $game" -ForegroundColor Green
Write-Host "(The client 'npm run dev' on :5173, if running, is separate - close its terminal to stop it.)"
