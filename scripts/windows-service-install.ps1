# ============================================================================
# WINDOWS 11 SERVICE INSTALLER — QR SMART RESTAURANT
# Cài đặt ứng dụng Node.js chạy nền tự động cùng Windows 11 (Không cần mở VS Code)
# Chạy PowerShell với quyền Administrator: .\scripts\windows-service-install.ps1
# ============================================================================

param(
    [string]$ProjectRoot = "C:\QRQUANAn",
    [string]$ServiceName = "QRSmartRestaurantServer",
    [int]$Port = 3000
)

$ErrorActionPreference = "Stop"

Write-Host "=== CÀI ĐẶT DỊCH VỤ WINDOWS 11 CHO QR SMART RESTAURANT ===" -ForegroundColor Cyan

# 1. Tạo thư mục logs và backups nếu chưa có
New-Item -ItemType Directory -Force -Path "$ProjectRoot\logs" | Out-Null
New-Item -ItemType Directory -Force -Path "$ProjectRoot\backups" | Out-Null

# 2. Build bản Production của giao diện React (apps/web/dist)
Write-Host "1. Đang biên dịch giao diện React Production..." -ForegroundColor Yellow
Push-Location $ProjectRoot
npm run build
Pop-Location

# 3. Mở cổng Windows Defender Firewall cho mạng nội bộ LAN của nhà hàng
Write-Host "2. Đang cấu hình Windows Firewall cho cổng TCP $Port..." -ForegroundColor Yellow
$ruleExists = Get-NetFirewallRule -DisplayName "QR Smart Restaurant HTTP" -ErrorAction SilentlyContinue
if (-not $ruleExists) {
    New-NetFirewallRule -DisplayName "QR Smart Restaurant HTTP" `
        -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Private,Domain | Out-Null
}

# 4. Đăng ký Windows Scheduled Task khởi chạy ở chế độ SYSTEM Service khi Windows khởi động
# (Không phụ thuộc người dùng đăng nhập và tự động khởi động lại nếu gặp sự cố)
$NodePath = (Get-Command node).Source
$ServerScript = "$ProjectRoot\apps\api\src\server.js"

Write-Host "3. Đang đăng ký dịch vụ khởi động tự động cùng Windows ($ServiceName)..." -ForegroundColor Yellow

$Action = New-ScheduledTaskAction -Execute $NodePath -Argument "`"$ServerScript`"" -WorkingDirectory $ProjectRoot
$Trigger = New-ScheduledTaskTrigger -AtStartup
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $ServiceName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -User "SYSTEM" `
    -RunLevel Highest `
    -Force | Out-Null

Start-ScheduledTask -TaskName $ServiceName

Write-Host "✅ Đã cài đặt và khởi chạy dịch vụ $ServiceName thành công tại http://localhost:$Port" -ForegroundColor Green
