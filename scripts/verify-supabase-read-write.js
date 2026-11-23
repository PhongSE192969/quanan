// ============================================================================
// VERIFY SUPABASE TABLES, CONSTRAINTS & SAFE READ/WRITE CLEANUP TEST
// Kiểm tra danh sách bảng, khóa ngoại, và kiểm thử Đọc/Ghi/Xóa bản ghi tạm an toàn
// ============================================================================

import { PrismaClient } from '@prisma/client';
import { sanitizeErrorMessage } from '../apps/api/src/config/supabase.js';

const prisma = new PrismaClient();

async function verifyDatabase() {
  console.log('====================================================================');
  console.log('🧪 KIỂM TRA BẢNG, RÀNG BUỘC & THAO TÁC ĐỌC/GHI SUPABASE POSTGRESQL');
  console.log('====================================================================');

  const tempIdemKey = `tmp-verify-rw-${Date.now()}`;
  const tempAuditId = `aud-tmp-verify-${Date.now()}`;

  try {
    // 1. Kiểm tra danh sách bảng đã tạo trong schema public
    const tableRows = await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `;
    const tables = tableRows.map((r) => r.table_name);
    const appTables = tables.filter((t) => t !== '_prisma_migrations');

    console.log(`1) Tổng số bảng trong schema public: ${tables.length} bảng (${appTables.length} bảng nghiệp vụ + 1 bảng _prisma_migrations)`);
    console.log(`   Danh sách bảng nghiệp vụ:\n   - ${appTables.join('\n   - ')}`);

    // 2. Kiểm tra số lượng khóa ngoại (Foreign Keys)
    const fkRows = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS fk_count
      FROM information_schema.table_constraints
      WHERE constraint_schema = 'public' AND constraint_type = 'FOREIGN KEY'
    `;
    console.log(`2) Tổng số ràng buộc Khóa ngoại (Foreign Keys): ${fkRows[0]?.fk_count || 0}`);

    // 3. Kiểm tra dữ liệu nền tảng đã Seed (Đảm bảo 0 giao dịch tài chính giả lập)
    const [
      restaurantCount,
      roleCount,
      userCount,
      categoryCount,
      menuItemCount,
      tableCount,
      paymentCount,
      ledgerCount,
    ] = await Promise.all([
      prisma.restaurant.count(),
      prisma.role.count(),
      prisma.user.count(),
      prisma.menuCategory.count(),
      prisma.menuItem.count(),
      prisma.restaurantTable.count(),
      prisma.paymentTransaction.count(),
      prisma.financialLedgerEntry.count(),
    ]);

    console.log('3) Kiểm tra dữ liệu cấu hình nền tảng trong Supabase:');
    console.log(`   - Nhà hàng (Restaurant):           ${restaurantCount}`);
    console.log(`   - Vai trò (Role):                  ${roleCount}`);
    console.log(`   - Tài khoản nhân sự (User):        ${userCount}`);
    console.log(`   - Danh mục món (MenuCategory):     ${categoryCount}`);
    console.log(`   - Món ăn (MenuItem):               ${menuItemCount}`);
    console.log(`   - Bàn ăn QR (RestaurantTable):     ${tableCount}`);
    console.log(`   - Giao dịch thanh toán (Payment):  ${paymentCount} (Đảm bảo 0 giao dịch giả lập)`);
    console.log(`   - Bút toán sổ cái (LedgerEntry):   ${ledgerCount} (Đảm bảo 0 bút toán giả lập)`);

    // 4. Kiểm thử GHI (CREATE) -> ĐỌC (READ) -> CẬP NHẬT (UPDATE) -> DỌN DẸP (DELETE) bản ghi tạm
    console.log('4) Đang kiểm thử thao tác Đọc/Ghi/Cập nhật/Xóa bản ghi tạm thời...');
    const createdIdem = await prisma.idempotencyRecord.create({
      data: {
        key: tempIdemKey,
        scope: 'VERIFY_READ_WRITE_TEST',
        responseStatus: 200,
        responseJson: JSON.stringify({ ok: true, step: 'created' }),
      },
    });

    const readBack = await prisma.idempotencyRecord.findUnique({
      where: { key: createdIdem.key },
    });
    if (!readBack || readBack.scope !== 'VERIFY_READ_WRITE_TEST') {
      throw new Error('Không đọc lại được bản ghi kiểm thử vừa ghi.');
    }

    const updatedIdem = await prisma.idempotencyRecord.update({
      where: { key: tempIdemKey },
      data: {
        responseJson: JSON.stringify({ ok: true, step: 'updated' }),
      },
    });
    if (!updatedIdem.responseJson.includes('updated')) {
      throw new Error('Cập nhật bản ghi kiểm thử thất bại.');
    }

    await prisma.auditLog.create({
      data: {
        id: tempAuditId,
        actionCode: 'TEMP_CONNECTIVITY_TEST',
        entityType: 'SYSTEM',
        entityId: 'verify-rw',
        reasonVi: 'Bản ghi kiểm thử kết nối tạm thời (Sẽ được xóa ngay)',
      },
    });

    // Dọn dẹp hoàn toàn bản ghi tạm
    await prisma.idempotencyRecord.delete({ where: { key: tempIdemKey } });
    await prisma.auditLog.delete({ where: { id: tempAuditId } });

    const verifyCleaned = await prisma.idempotencyRecord.findUnique({
      where: { key: tempIdemKey },
    });
    if (verifyCleaned !== null) {
      throw new Error('Dọn dẹp bản ghi kiểm thử chưa hoàn tất.');
    }

    console.log('   - Kết quả Đọc/Ghi & Dọn dẹp:       ✅ THÀNH CÔNG 100% (Đã xóa sạch bản ghi tạm)');
    console.log('====================================================================');
  } catch (err) {
    console.error('❌ Lỗi kiểm tra:', sanitizeErrorMessage(err.message));
    process.exitCode = 1;
  } finally {
    // Đảm bảo dọn dẹp ngay cả khi có lỗi giữa chừng
    await prisma.idempotencyRecord.deleteMany({ where: { key: tempIdemKey } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { id: tempAuditId } }).catch(() => {});
    await prisma.$disconnect();
  }
}

verifyDatabase();
