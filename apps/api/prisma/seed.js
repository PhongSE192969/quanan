// ============================================================================
// PRISMA SEED SCRIPT — SAFE DEVELOPMENT SEED FOR SUPABASE POSTGRESQL
// Không bao giờ ghi đè hoặc chèn dữ liệu test vào cơ sở dữ liệu đã có giao dịch thật
// ============================================================================

import { PrismaClient } from '@prisma/client';
import { buildInitialSeedSnapshot } from '../src/db/seedData.js';
import { env } from '../src/config/env.js';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Đang kiểm tra môi trường và trạng thái cơ sở dữ liệu Supabase PostgreSQL...');

  if (env.NODE_ENV === 'production') {
    console.error(
      '⛔ CẢNH BÁO AN TOÀN: Không được phép chạy development seed trong môi trường NODE_ENV=production!'
    );
    process.exit(1);
  }

  const existingPaymentsCount = await prisma.paymentTransaction.count();
  const existingLedgerCount = await prisma.financialLedgerEntry.count();

  if (existingPaymentsCount > 0 || existingLedgerCount > 0) {
    console.error(
      '⛔ CẢNH BÁO AN TOÀN: Phát hiện dữ liệu giao dịch tài chính trong Supabase. Hủy quá trình seed để bảo vệ dữ liệu!'
    );
    process.exit(1);
  }

  const snapshot = buildInitialSeedSnapshot();

  // Chỉ khởi tạo cấu hình nền tảng (Nhà hàng, Vai trò, Tài khoản nhân sự mẫu, Danh mục, Thực đơn, Bàn ăn trống)
  // Tuyệt đối KHÔNG chèn giao dịch tài chính giả lập (PaymentTransaction, FinancialLedgerEntry, Bill, Shift) vào Supabase!
  await prisma.$transaction(async (tx) => {
    await tx.restaurant.upsert({
      where: { id: snapshot.restaurant.id },
      update: {},
      create: {
        ...snapshot.restaurant,
        createdAt: new Date(snapshot.restaurant.createdAt),
        updatedAt: new Date(snapshot.restaurant.updatedAt),
      },
    });

    for (const role of snapshot.roles) {
      await tx.role.upsert({
        where: { code: role.code },
        update: { nameVi: role.nameVi, description: role.description },
        create: role,
      });
    }

    for (const user of snapshot.users) {
      await tx.user.upsert({
        where: { username: user.username },
        update: {},
        create: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          passwordHash: user.passwordHash,
          pinHash: user.pinHash,
          roleCode: user.roleCode,
          isActive: user.isActive,
          isTestRecord: true,
        },
      });
    }

    for (const bank of snapshot.bankConfigs) {
      await tx.bankAccountConfig.upsert({
        where: { id: bank.id },
        update: {},
        create: {
          ...bank,
          createdAt: new Date(bank.createdAt),
          updatedAt: new Date(bank.updatedAt),
        },
      });
    }

    for (const cat of snapshot.menuCategories) {
      await tx.menuCategory.upsert({
        where: { code: cat.code },
        update: {},
        create: {
          ...cat,
          createdAt: new Date(cat.createdAt),
          updatedAt: new Date(cat.updatedAt),
        },
      });
    }

    for (const item of snapshot.menuItems) {
      await tx.menuItem.upsert({
        where: { sku: item.sku },
        update: {},
        create: {
          ...item,
          createdAt: new Date(item.createdAt),
          updatedAt: new Date(item.updatedAt),
        },
      });
    }

    for (const table of snapshot.tables) {
      await tx.restaurantTable.upsert({
        where: { tableCode: table.tableCode },
        update: {},
        create: {
          ...table,
          status: 'IDLE',
          activeSessionId: null,
          createdAt: new Date(table.createdAt),
          updatedAt: new Date(table.updatedAt),
        },
      });
    }
  }, { maxWait: 15000, timeout: 60000 });

  console.log(
    '✅ Đã khởi tạo dữ liệu cấu hình nền tảng (Nhà hàng, 4 Vai trò, 5 Nhân sự mẫu, 5 Danh mục, 14 Món ăn, 10 Bàn trống) lên Supabase PostgreSQL (0 giao dịch tài chính giả lập)!'
  );
}

main()
  .catch((err) => {
    console.error('❌ Lỗi khi chạy seed Supabase:', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
