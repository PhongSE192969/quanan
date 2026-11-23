# ============================================================================
# AUTOMATED SUPABASE POSTGRESQL BACKUP SCRIPT (WINDOWS 11)
# Sao lưu độc lập khỏi giới hạn gói Supabase Free bằng pg_dump
# ============================================================================

param(
    [string]$ProjectRoot = "C:\QRQUANAn",
    [string]$BackupDir = "C:\QRQUANAn\backups",
    [int]$RetentionDays = 30
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$EnvFile = Join-Path $ProjectRoot ".env"
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        if ($_ -match "^\s*DIRECT_URL\s*=\s*`"?([^`"]+)`"?") {
            $env:DIRECT_URL = $matches[1]
        }
    }
}

if (-not $env:DIRECT_URL -or $env:DIRECT_URL -match "YOUR-PROJECT-REF") {
    Write-Warning "Chưa cấu hình DIRECT_URL thực tế của Supabase trong file .env. Vui lòng cập nhật .env trước khi chạy pg_dump."
    exit 0
}

$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$BackupFile = Join-Path $BackupDir "qr_smart_restaurant_$Timestamp.dump"

Write-Host "Đang sao lưu cơ sở dữ liệu Supabase PostgreSQL về: $BackupFile ..." -ForegroundColor Cyan
pg_dump --dbname="$env:DIRECT_URL" --format=custom --no-owner --no-acl --file="$BackupFile"

# Xóa bản sao lưu cũ quá số ngày lưu trữ
Get-ChildItem -Path $BackupDir -Filter "*.dump" | Where-Object {
    $_.LastWriteTime -lt (Get-Date).AddDays(-$RetentionDays)
} | Remove-Item -Force

Write-Host "✅ Sao lưu hoàn tất: $BackupFile" -ForegroundColor Green
