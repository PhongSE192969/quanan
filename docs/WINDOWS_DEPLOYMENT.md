# Hướng Dẫn Triển Khai Máy Chủ Windows 11 (Self-Hosted Windows Server)

Tài liệu này hướng dẫn triển khai hệ thống **QR Smart Restaurant** chạy ổn định 24/7 trên một máy tính Windows 11 đặt tại quầy thu ngân nhà hàng mà không cần thuê VPS trả phí và không cần mở cửa sổ VS Code hay Antigravity.

---

## 1. Cấu Hình Tối Ưu Hóa Hệ Điều Hành Windows 11

1. **Tắt chế độ Ngủ (Sleep / Hibernate):**
   Mở PowerShell (Quyền Administrator) và chạy:
   ```powershell
   powercfg /change standby-timeout-ac 0
   powercfg /change hibernate-timeout-ac 0
   powercfg /change monitor-timeout-ac 30
   ```
2. **Cấu hình Khung giờ Hoạt động (Active Hours) của Windows Update:**
   Thiết lập Active Hours từ `07:00` đến `23:30` trong `Settings -> Windows Update -> Advanced options` để Windows không bao giờ tự khởi động lại trong giờ nhà hàng đón khách.
3. **Bật Tự khởi động khi có điện lại (AC Power Recovery) & Bộ lưu điện UPS:**
   Trong BIOS máy tính, bật `Restore on AC Power Loss -> Power On`. Trang bị bộ lưu điện UPS 650VA–1000VA cho máy tính thu ngân và modem Wi-Fi/4G.

---

## 2. Biên Dịch Production & Cài Đặt Dịch Vụ Windows Tự Động

Máy chủ Express đã được cấu hình để phục vụ trực tiếp cả REST API (`/api/v1`), Socket.IO (`/socket.io`), và bản build giao diện React (`apps/web/dist`) trên cùng một cổng `3000`.

Chạy lệnh cài đặt dịch vụ tự động (PowerShell Administrator):
```powershell
cd C:\QRQUANAn
powershell -ExecutionPolicy Bypass -File .\scripts\windows-service-install.ps1
```

Script này sẽ:
1. Build giao diện React Production (`npm run build`).
2. Mở cổng TCP `3000` trên Windows Firewall cho mạng LAN nội bộ của nhà hàng.
3. Đăng ký dịch vụ nền `QRSmartRestaurantServer` chạy dưới quyền `SYSTEM` ngay khi Windows khởi động (trước cả khi đăng nhập màn hình Windows) với cơ chế tự động khởi động lại (`RestartCount = 999`) nếu tiến trình gặp lỗi.

---

## 3. Truy Cập Trong Mạng LAN Nội Bộ & Qua Cloudflare Tunnel (HTTPS)

### A. Truy cập trong mạng Wi-Fi / LAN nội bộ nhà hàng
Tìm địa chỉ IP LAN của máy tính Windows 11 (`ipconfig`, ví dụ `192.168.1.100`).
- Máy thu ngân: `http://localhost:3000/admin`
- Màn hình Bếp (Tablet/TV trong mạng Wi-Fi): `http://192.168.1.100:3000/admin`
- Điện thoại khách bắt Wi-Fi quán: `http://192.168.1.100:3000/m/table/A01?k=qrtok_a01_8f9e2d1c`

### B. Truy cập từ xa qua Internet / 4G bằng Cloudflare Tunnel (HTTPS miễn phí)
Để khách hàng dùng 4G quét mã QR và Chủ quán xem báo cáo tài chính từ xa mà không cần mở port modem:
1. Tạo một Tunnel trong bảng điều khiển **Cloudflare Zero Trust -> Networks -> Tunnels**.
2. Trỏ Public Hostname (VD: `order.tennhahang.vn`) về `http://localhost:3000`.
3. Chạy script cài đặt dịch vụ Windows cho Cloudflare Tunnel:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\cloudflared-setup.ps1 -TunnelToken "<TOKEN_CUA_BAN>"
   ```

---

## 4. Sao Lưu Tự Động & Giới Hạn Cần Lưu Ý

- **Giới hạn kiến trúc máy chủ vật lý + CSDL đám mây:**
  Vì cơ sở dữ liệu chính đặt trên **Supabase PostgreSQL**, máy chủ Windows 11 tại nhà hàng cần có kết nối Internet để đọc/ghi dữ liệu lên Supabase. Khuyến nghị chuẩn bị sẵn chức năng phát sóng Hotspot 4G dự phòng trên điện thoại quầy thu ngân để chuyển mạng trong 10 giây nếu đường truyền cáp quang gặp sự cố.
- **Lên lịch sao lưu `pg_dump` hàng ngày:**
  Script `scripts\windows-backup-supabase.ps1` thực hiện sao lưu toàn bộ CSDL Supabase về thư mục `C:\QRQUANAn\backups` độc lập hoàn toàn với giới hạn gói Supabase Free.
