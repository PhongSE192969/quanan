# Hướng Dẫn Kết Nối & Di Trú Cơ Sở Dữ Liệu Supabase PostgreSQL

## 1. Lấy Chuỗi Kết Nối Từ Supabase Dashboard

1. Đăng nhập vào [Supabase](https://supabase.com) và tạo một Project mới (Khuyến nghị chọn Region: **Southeast Asia (Singapore)** để có độ trễ thấp nhất từ Việt Nam).
2. Vào **Project Settings -> Database -> Connection string**:
   - Sao chép chuỗi **Transaction Pooler (Port 6543)** gán vào biến `DATABASE_URL` trong file `C:\QRQUANAn\.env` (thêm `?pgbouncer=true&connection_limit=10`).
   - Sao chép chuỗi **Session / Direct Connection (Port 5432)** gán vào biến `DIRECT_URL` trong file `C:\QRQUANAn\.env`.

---

## 2. Chạy Migration & Khởi Tạo Dữ Liệu Mẫu An Toàn

Mở terminal tại `C:\QRQUANAn` và thực thi:

```powershell
# 1. Sinh Prisma Client tương thích với schema
npm run db:generate

# 2. Áp dụng bảng, khóa ngoại, ràng buộc và chỉ mục lên Supabase PostgreSQL
npm run db:migrate

# 3. Khởi tạo dữ liệu mẫu an toàn (10 bàn, thực đơn Tiếng Việt, 4 vai trò nhân sự, gắn cờ isTestRecord = true)
npm run db:seed
```

> **Lưu ý an toàn:** Script `prisma/seed.js` sẽ tự động kiểm tra bảng `PaymentTransaction`. Nếu phát hiện bất kỳ giao dịch thực tế nào (`isTestRecord = false`), script sẽ từ chối ghi đè nhằm bảo vệ tuyệt đối dữ liệu tài chính của nhà hàng.
