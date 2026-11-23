// ============================================================================
// NƠI KẾT NỐI TRUNG TÂM TỚI SUPABASE POSTGRESQL (apps/api/src/config/supabase.js)
// ============================================================================
// Bạn có thể cấu hình kết nối Supabase theo 1 trong 2 cách:
//   CÁCH 1 (Khuyến nghị): Điền DATABASE_URL và DIRECT_URL trong file c:\QRQUANAn\.env
//   CÁCH 2 (Trên giao diện Web): Đăng nhập tài khoản Chủ quán (chuquan / Owner@123)
//          -> Vào mục "Nhật ký Audit & Ngân hàng" -> Nhập chuỗi DATABASE_URL để kết nối nóng!
// ============================================================================

import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ENV_PATH = path.resolve(__dirname, '../../../../.env');

let prismaInstance = null;

/**
 * Kiểm tra chuỗi DATABASE_URL có phải là chuỗi Supabase thực tế (đã thay placeholder) hay chưa
 */
export function isValidSupabaseUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('postgresql://') && !trimmed.startsWith('postgres://')) {
    return false;
  }
  if (
    trimmed.includes('[YOUR-PROJECT-REF]') ||
    trimmed.includes('[YOUR-DB-PASSWORD]') ||
    trimmed.includes('YOUR_PASSWORD')
  ) {
    return false;
  }
  return true;
}

/**
 * Khởi tạo hoặc lấy PrismaClient kết nối tới Supabase PostgreSQL
 */
export function getSupabasePrismaClient(customDatabaseUrl = null) {
  const targetUrl = customDatabaseUrl || process.env.DATABASE_URL || env.DATABASE_URL;
  if (!isValidSupabaseUrl(targetUrl)) {
    return null;
  }

  if (!prismaInstance || customDatabaseUrl) {
    prismaInstance = new PrismaClient({
      datasources: {
        db: {
          url: targetUrl,
        },
      },
      log: ['error', 'warn'],
    });
  }
  return prismaInstance;
}

export function sanitizeErrorMessage(rawMessage) {
  if (!rawMessage) return 'Lỗi không xác định';
  return String(rawMessage).replace(/:([^:@/\s]+)@/g, ':********@');
}

/**
 * Kiểm tra kết nối trực tiếp chỉ đọc (Read-Only) tới Supabase PostgreSQL
 * Tuyệt đối không sửa đổi dữ liệu hoặc cấu trúc bảng hiện có.
 */
export async function testSupabaseConnection(customDatabaseUrl = null) {
  const targetUrl = customDatabaseUrl || process.env.DATABASE_URL || env.DATABASE_URL;
  const directUrl = process.env.DIRECT_URL || env.DIRECT_URL;

  if (!isValidSupabaseUrl(targetUrl)) {
    return {
      configured: false,
      connected: false,
      tablesReady: false,
      publicTablesCount: 0,
      maskedUrl: maskDatabaseUrl(targetUrl),
      maskedDirectUrl: maskDatabaseUrl(directUrl),
      messageVi:
        'Chưa điền chuỗi kết nối DATABASE_URL hợp lệ của Supabase trong file .env.',
    };
  }

  const client = getSupabasePrismaClient(targetUrl);
  try {
    const startMs = Date.now();
    const metaRows = await client.$queryRaw`
      SELECT current_database() AS db_name, current_user AS db_user
    `;
    const latencyMs = Date.now() - startMs;

    const tableRows = await client.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `;
    const publicTables = Array.isArray(tableRows) ? tableRows.map((r) => r.table_name) : [];

    // Kiểm tra bảng Restaurant của hệ thống đã tồn tại chưa (Chỉ đọc)
    const tablesReady = publicTables.includes('Restaurant');

    return {
      configured: true,
      connected: true,
      tablesReady,
      publicTablesCount: publicTables.length,
      publicTables,
      dbName: metaRows?.[0]?.db_name || 'postgres',
      dbUser: metaRows?.[0]?.db_user || 'postgres',
      latencyMs,
      maskedUrl: maskDatabaseUrl(targetUrl),
      maskedDirectUrl: maskDatabaseUrl(directUrl),
      messageVi: tablesReady
        ? `Đã kết nối Supabase PostgreSQL thành công (${latencyMs}ms) — Phát hiện ${publicTables.length} bảng trong schema public.`
        : `Đã kết nối Supabase PostgreSQL thành công (${latencyMs}ms) — Hiện có ${publicTables.length} bảng trong schema public (Chưa có bảng Restaurant của dự án).`,
    };
  } catch (err) {
    const safeError = sanitizeErrorMessage(err.message);
    return {
      configured: true,
      connected: false,
      tablesReady: false,
      publicTablesCount: 0,
      maskedUrl: maskDatabaseUrl(targetUrl),
      maskedDirectUrl: maskDatabaseUrl(directUrl),
      errorDetail: safeError,
      messageVi: `Kết nối Supabase thất bại: ${safeError}`,
    };
  }
}

/**
 * Lưu chuỗi kết nối DATABASE_URL và DIRECT_URL mới vào file c:\QRQUANAn\.env
 */
export function saveSupabaseUrlsToEnvFile({ databaseUrl, directUrl }) {
  const cleanDbUrl = String(databaseUrl || '').trim();
  const cleanDirectUrl = String(directUrl || cleanDbUrl).trim();

  if (!isValidSupabaseUrl(cleanDbUrl)) {
    throw new Error(
      'Chuỗi DATABASE_URL không hợp lệ. Chuỗi phải bắt đầu bằng postgresql:// và không chứa placeholder [YOUR-PROJECT-REF].'
    );
  }

  process.env.DATABASE_URL = cleanDbUrl;
  process.env.DIRECT_URL = cleanDirectUrl;

  let envContent = '';
  if (fs.existsSync(ROOT_ENV_PATH)) {
    envContent = fs.readFileSync(ROOT_ENV_PATH, 'utf8');
  }

  if (envContent.match(/^DATABASE_URL=.*$/m)) {
    envContent = envContent.replace(/^DATABASE_URL=.*$/m, `DATABASE_URL="${cleanDbUrl}"`);
  } else {
    envContent += `\nDATABASE_URL="${cleanDbUrl}"\n`;
  }

  if (envContent.match(/^DIRECT_URL=.*$/m)) {
    envContent = envContent.replace(/^DIRECT_URL=.*$/m, `DIRECT_URL="${cleanDirectUrl}"`);
  } else {
    envContent += `DIRECT_URL="${cleanDirectUrl}"\n`;
  }

  fs.writeFileSync(ROOT_ENV_PATH, envContent, 'utf8');
  // Reset instance để kết nối lại bằng URL mới
  prismaInstance = null;
}

export function maskDatabaseUrl(url) {
  if (!url) return '(Chưa cấu hình)';
  return String(url).replace(/:([^/]+)@/, ':********@');
}
