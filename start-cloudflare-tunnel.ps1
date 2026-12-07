<#
.SYNOPSIS
    Mo 2 Cloudflare Quick Tunnel de giao vien test SmartLight tu xa:
      1) He thong Web chinh + API (BE + FE): http://localhost:5203
      2) He thong SCADA / HES WebForms:      http://localhost:54701
#>

$ErrorActionPreference = "Stop"

function Resolve-Cloudflared {
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidates = @(
        "$env:ProgramFiles\cloudflared\cloudflared.exe",
        "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
        "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe"
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    return $null
}

function Start-TunnelWindow([string]$ScriptText) {
    $bytes = [System.Text.Encoding]::Unicode.GetBytes($ScriptText)
    $encoded = [Convert]::ToBase64String($bytes)
    Start-Process powershell -ArgumentList "-NoExit", "-EncodedCommand", $encoded
}

$cf = Resolve-Cloudflared
if (-not $cf) {
    Write-Host "[SmartLight] Chua tim thay 'cloudflared'. Dang cai dat qua winget..." -ForegroundColor Yellow
    winget install --id Cloudflare.cloudflared --accept-package-agreements --accept-source-agreements
    $cf = Resolve-Cloudflared
    if (-not $cf) {
        Write-Host "[Loi] Khong tim thay cloudflared sau khi cai. Hay dong/mo lai PowerShell va chay lai script." -ForegroundColor Red
        exit 1
    }
}

Write-Host ""
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  SMARTLIGHT CLOUDFLARE TUNNEL LAUNCHER" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "Dam bao ban da chay san BE (5203), HesService (5088/1883)," -ForegroundColor Gray
Write-Host "DeviceSimulator va HES.WebForms (54701) truoc khi gui link!" -ForegroundColor Gray
Write-Host ""

$runnerMain = @"
Write-Host '=== TUNNEL 1: SMARTLIGHT WEB + API (copy link https://*.trycloudflare.com ben duoi) ===' -ForegroundColor Green
for (`$i = 1; `$i -le 5; `$i++) {
    & '$cf' tunnel --url http://localhost:5203
    Write-Host "[!] Tunnel 1 bi ngat hoac gap loi 429 (lan `$i/5). Thu lai sau 8 giay..." -ForegroundColor Yellow
    Start-Sleep -Seconds 8
}
"@

$runnerHes = @"
Write-Host '=== TUNNEL 2: SMARTLIGHT HES SCADA WEBFORMS (copy link https://*.trycloudflare.com ben duoi) ===' -ForegroundColor Cyan
for (`$i = 1; `$i -le 5; `$i++) {
    & '$cf' tunnel --url http://localhost:54701 --http-host-header localhost:54701
    Write-Host "[!] Tunnel 2 bi ngat hoac gap loi 429 (lan `$i/5). Thu lai sau 8 giay..." -ForegroundColor Yellow
    Start-Sleep -Seconds 8
}
"@

Start-TunnelWindow $runnerMain
Write-Host "Dang mo Tunnel 1 (5203)... Cho 6 giay truoc khi mo Tunnel 2 de tranh loi 429..." -ForegroundColor Yellow
Start-Sleep -Seconds 6
Start-TunnelWindow $runnerHes

Write-Host "Da mo 2 cua so Tunnel! Neu van bao 429 lien tuc, hay dung tinh nang Dev Tunnels co san trong Visual Studio (Access: Public)." -ForegroundColor Green
