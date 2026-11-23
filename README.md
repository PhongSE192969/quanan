# QR Smart Restaurant — Hệ Thống Quản Lý Nhà Hàng, Đặt Món QR & Đối Soát Tiền Mặt 3 Bước

Ứng dụng quản lý nhà hàng toàn diện dành cho các nhà hàng và quán ăn quy mô vừa và nhỏ tại Việt Nam, tự vận hành trên máy tính **Windows 11** kết hợp cơ sở dữ liệu **Supabase PostgreSQL** và giao tiếp thời gian thực **Socket.IO**.

---

## Điểm Khác Biệt Cốt Lõi: Cơ Chế Xác Thực & Đối Soát Tiền Mặt 3 Bước

1. **Bước 1 — Khách hàng khai báo tiền mặt (`CustomerCashDeclaration`):**
   Khách xem tổng tiền hóa đơn (VD: `350.000 ₫`), chọn hoặc nhập số tiền mặt đưa cho nhân viên (VD: `500.000 ₫`). Hệ thống tự tính tiền thừa dự kiến (`150.000 ₫`), khóa hóa đơn chống gọi thêm món ngầm, và lưu bản khai báo gốc bất biến. **Khai báo của khách không bao giờ tự đánh dấu hóa đơn là đã thanh toán.**
2. **Bước 2 — Nhân viên xác nhận thực thu (`StaffCashConfirmation`):**
   Nhân viên/Thu ngân nhận tiền vật lý, nhập số tiền thực nhận và tiền thừa đã thối lại. Tiền thực thu ghi nhận vào doanh thu và két tiền đúng bằng giá trị hóa đơn (`350.000 ₫`, tuyệt đối không gộp `150.000 ₫` tiền thối vào doanh thu). Nếu số tiền nhân viên xác nhận khác với số tiền khách khai báo ở Bước 1, hệ thống tự động gắn cờ chênh lệch, giữ nguyên bản khai báo gốc của khách và bắt buộc nhập lý do giải trình.
3. **Bước 3 — Đối soát két tiền cuối ca (`ShiftReconciliation`):**
   Cuối ca làm việc, hệ thống tính toán tự động:
   $$\text{Số dư tiền mặt lý thuyết} = \text{Tiền đầu ca} + \text{Thực thu tiền mặt} + \text{Thu khác} - \text{Hoàn tiền} - \text{Chi phí được duyệt} - \text{Rút quỹ}$$
   $$\text{Chênh lệch két tiền} = \text{Tiền mặt thực đếm} - \text{Số dư tiền mặt lý thuyết}$$
   Mọi khoản thiếu quỹ (VD: `-150.000 ₫`) hoặc thừa quỹ đều được lưu vết kiểm toán, yêu cầu giải trình và phê duyệt của Quản lý/Chủ quán trước khi khóa sổ ca bất biến.

---

## Cấu Trúc Thư Mục Monorepo

```text
c:\QRQUANAn\
├── apps/
│   ├── api/                  # Node.js + Express.js + Socket.IO + Prisma ORM
│   │   ├── prisma/           # schema.prisma, SQL migrations & seed.js
│   │   └── src/              # Config, Middleware, Transactional Store, Services, Routes
│   └── web/                  # React + Vite + Tailwind CSS (100% Tiếng Việt)
│       └── src/              # Giao diện Khách quét QR, Thu ngân, Bếp KDS, Quản lý & Chủ quán
├── packages/
│   └── shared/               # Hằng số trạng thái, Toán học tiền tệ số nguyên VND & VietQR EMVCo
├── scripts/                  # Script cài đặt Windows 11 Service, Cloudflare Tunnel & Backup pg_dump
├── tests/                    # Kiểm thử tự động Unit Tests & Full-Stack API Integration Tests
├── docs/                     # Tài liệu triển khai Windows 11 & cấu hình Supabase
└── .env.example              # Mẫu cấu hình biến môi trường
```

---

## Tài Khoản Mẫu Kiểmử (5 Vai Trò)

| Vai trò | Tên đăng nhập | Mật khẩu | Mã PIN | Quyền hạn chính |
|---|---|---|---|---|
| **Chủ nhà hàng (`OWNER`)** | `chuquan` | `Owner@123` | `8888` | Toàn quyền hệ thống, Dashboard tài chính, Sổ cái, Audit Log, Đổi TK ngân hàng VietQR |
| **Quản lý (`MANAGER`)** | `quanly` | `Manager@123` | `6666` | Quản lý thực đơn, tình trạng món, ca làm việc, duyệt đối soát két, xác thực VietQR, hoàn tiền |
| **Thu ngân / Phục vụ (`CASHIER_STAFF`)** | `thungan` / `phucvu` | `Cashier@123` / `Staff@123` | `1234` | Xác nhận bàn có khách, xác nhận thực thu tiền mặt Bước 2, kiểm đếm tiền cuối ca |
| **Nhân viên Bếp (`KITCHEN_STAFF`)** | `bep` | `Kitchen@123` | `5555` | Màn hình KDS tiếp nhận đơn, cập nhật chế biến, báo hết món tức thì |
| **Khách hàng (`CUSTOMER`)** | *Không cần tài khoản* | — | — | Quét mã QR tại bàn (`/m/table/A01?k=qrtok_a01_8f9e2d1c`), đặt món, khai báo tiền mặt, VietQR |
