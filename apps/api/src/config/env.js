import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const rawDbUrl = process.env.DATABASE_URL || '';
const isRealSupabaseConfigured =
  Boolean(rawDbUrl) &&
  !rawDbUrl.includes('[YOUR-PROJECT-REF]') &&
  !rawDbUrl.includes('[YOUR-DB-PASSWORD]');

export const env = Object.freeze({
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || '0.0.0.0',
  FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  PUBLIC_RESTAURANT_BASE_URL:
    process.env.PUBLIC_RESTAURANT_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
  DATABASE_URL: rawDbUrl,
  DIRECT_URL: process.env.DIRECT_URL || rawDbUrl,
  DB_PROVIDER_MODE: 'prisma',
  IS_SUPABASE_CREDENTIALS_CONFIGURED: isRealSupabaseConfigured,
  JWT_SECRET:
    process.env.JWT_SECRET || 'qr_smart_restaurant_dev_jwt_secret_key_change_in_prod_2026',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '12h',
  TABLE_SESSION_SIGNING_SECRET:
    process.env.TABLE_SESSION_SIGNING_SECRET || 'qr_smart_table_session_signing_secret_2026',
  BANK_CONFIG_HMAC_SECRET:
    process.env.BANK_CONFIG_HMAC_SECRET || 'qr_smart_bank_config_hmac_secret_2026',
  AUTO_BANK_WEBHOOK_ENABLED: process.env.AUTO_BANK_WEBHOOK_ENABLED === 'true',
  BANK_WEBHOOK_PROVIDER: process.env.BANK_WEBHOOK_PROVIDER || 'NONE',
  BANK_WEBHOOK_SECRET: process.env.BANK_WEBHOOK_SECRET || '',
  CLOUDFLARE_TUNNEL_ENABLED: process.env.CLOUDFLARE_TUNNEL_ENABLED === 'true',
  CLOUDFLARE_PUBLIC_HOSTNAME: process.env.CLOUDFLARE_PUBLIC_HOSTNAME || '',
});
