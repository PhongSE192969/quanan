# ============================================================================
# WINDOWS WATCHDOG HEALTH CHECK SCRIPT
# Kiểm tra định kỳ mỗi 2 phút, tự động khởi động lại dịch vụ nếu không phản hồi
# ============================================================================

param(
    [string]$HealthUrl = "http://localhost:3000/api/v1/health",
    [string]$ServiceName = "QRSmartRestaurantServer",
    [string]$LogFile = "C:\QRQUANAn\logs\watchdog.log"
)

try {
    $response = Invoke-RestMethod -Uri $HealthUrl -Method Get -TimeoutSec 5
    if ($response.success -ne $true) {
        throw "Health check returned non-success"
    }
} catch {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    Add-Content -Path $LogFile -Value "[$ts] Cảnh báo: Máy chủ không phản hồi ($($_.Exception.Message)). Đang khởi động lại dịch vụ $ServiceName..."
    Start-ScheduledTask -TaskName $ServiceName -ErrorAction SilentlyContinue
}
