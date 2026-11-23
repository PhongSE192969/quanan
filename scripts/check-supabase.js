// ============================================================================
// CLI KIỂM TRA KẾT NỐI CHỈ ĐỌC (READ-ONLY) TỚI SUPABASE POSTGRESQL
// Chạy lệnh: npm run supabase:check
// Tuyệt đối không in mật khẩu và không sửa đổi dữ liệu hiện có.
// ============================================================================

import { PrismaClient } from '@prisma/client';
import {
  testSupabaseConnection,
  maskDatabaseUrl,
  sanitizeErrorMessage,
} from '../apps/api/src/config/supabase.js';
import { env } from '../apps/api/src/config/env.js';

async function run() {
  console.log('====================================================================');
  console.log('🔍 KIỂM TRA KẾT NỐI CHỈ ĐỌC (READ-ONLY) SUPABASE POSTGRESQL');
  console.log('====================================================================');
  console.log(`• DB_PROVIDER_MODE:           ${env.DB_PROVIDER_MODE}`);
  console.log(`• Transaction Pooler (6543):  ${maskDatabaseUrl(env.DATABASE_URL)}`);
  console.log(`• Session Pooler (5432):      ${maskDatabaseUrl(env.DIRECT_URL)}`);
  console.log('--------------------------------------------------------------------');

  // 1. Kiểm tra kết nối qua DATABASE_URL (Transaction Pooler - Port 6543)
  console.log('1) Đang kiểm tra kết nối qua DATABASE_URL (Transaction Pooler - Cổng 6543)...');
  const poolerRes = await testSupabaseConnection(env.DATABASE_URL);
  console.log(`   - Kết nối Transaction Pooler: ${poolerRes.connected ? '✅ THÀNH CÔNG' : '❌ THẤT BẠI'}`);
  if (poolerRes.connected) {
    console.log(`   - Độ trễ phản hồi:            ${poolerRes.latencyMs} ms`);
    console.log(`   - Database / User:            ${poolerRes.dbName} / ${poolerRes.dbUser}`);
    console.log(`   - Số bảng hiện có (public):   ${poolerRes.publicTablesCount} bảng`);
    if (poolerRes.publicTables?.length > 0) {
      console.log(`   - Danh sách bảng hiện có:     ${poolerRes.publicTables.join(', ')}`);
    }
  } else {
    console.log(`   - Chi tiết lỗi:               ${poolerRes.messageVi}`);
  }

  // 2. Kiểm tra kết nối qua DIRECT_URL (Session Pooler - Port 5432)
  console.log('--------------------------------------------------------------------');
  console.log('2) Đang kiểm tra kết nối qua DIRECT_URL (Session Pooler - Cổng 5432)...');
  const directClient = new PrismaClient({
    datasources: { db: { url: env.DIRECT_URL } },
    log: ['error'],
  });
  let directConnected = false;
  try {
    const t0 = Date.now();
    await directClient.$queryRaw`SELECT 1`;
    const directLatency = Date.now() - t0;
    directConnected = true;
    console.log(`   - Kết nối Session Pooler:     ✅ THÀNH CÔNG (${directLatency} ms)`);
  } catch (err) {
    console.log(`   - Kết nối Session Pooler:     ❌ THẤT BẠI`);
    console.log(`   - Chi tiết lỗi:               ${sanitizeErrorMessage(err.message)}`);
  } finally {
    await directClient.$disconnect();
  }

  console.log('====================================================================');
  if (!poolerRes.connected || !directConnected) {
    process.exitCode = 1;
  }
}

run();
