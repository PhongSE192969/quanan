# ============================================================================
# CLOUDFLARE TUNNEL SETUP SCRIPT (WINDOWS 11)
# Cho phép khách hàng quét mã QR qua mạng 4G/5G và Chủ quán xem báo cáo từ xa qua HTTPS
# ============================================================================

param(
    [Parameter(Mandatory=$true)]
    [string]$TunnelToken
)

$ErrorActionPreference = "Stop"

Write-Host "=== CÀI ĐẶT CLOUDFLARE TUNNEL WINDOWS SERVICE ===" -ForegroundColor Cyan

if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
    Write-Host "Đang cài đặt cloudflared qua Winget..." -ForegroundColor Yellow
    winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
}

cloudflared service install $TunnelToken
Start-Service cloudflared

Write-Host "✅ Cloudflare Tunnel đã được cài đặt thành Windows Service và tự động kết nối HTTPS về http://localhost:3000" -ForegroundColor Green
