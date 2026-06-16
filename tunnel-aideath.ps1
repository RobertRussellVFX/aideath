# tunnel-aideath.ps1 — expose the local game server to the internet via Cloudflare.
# Run this in a SEPARATE terminal AFTER start-aideath.ps1 is running.
# It prints a https://<random>.trycloudflare.com URL — share that with friends.
#
# Usage:  powershell -ExecutionPolicy Bypass -File .\tunnel-aideath.ps1

$GamePort = 3001

# Find cloudflared wherever it is (PATH, winget's Program Files install, or repo).
$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf) {
  $candidates = @(
    "$env:ProgramFiles\cloudflared\cloudflared.exe",
    "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
    "$PSScriptRoot\cloudflared.exe"
  )
  $cf = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $cf) {
  Write-Error "cloudflared not found. Install it with:  winget install Cloudflare.cloudflared"
  exit 1
}

# Make sure the game server is actually up first.
try {
  $null = Invoke-WebRequest "http://localhost:$GamePort/health" -TimeoutSec 3 -UseBasicParsing
} catch {
  Write-Warning "Game server isn't responding on :$GamePort. Run .\start-aideath.ps1 first."
}

Write-Host "Starting Cloudflare tunnel to http://localhost:$GamePort ..." -ForegroundColor Cyan
Write-Host "Share the https://<...>.trycloudflare.com URL below with your friends." -ForegroundColor Yellow
Write-Host "Press Ctrl+C to stop the tunnel (your friends will be disconnected)." -ForegroundColor DarkGray
Write-Host ""
& $cf tunnel --url "http://localhost:$GamePort"
