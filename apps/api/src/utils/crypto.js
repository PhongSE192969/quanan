// ============================================================================
// CRYPTOGRAPHIC & TOKEN UTILITIES (NODE.JS NATIVE CRYPTO — WINDOWS 11 SAFE)
// ============================================================================

import crypto from 'node:crypto';

const SALT_PREFIX = 'qr_smart_v1_salt_';

export function hashPassword(plainText) {
  const salt = crypto.createHash('sha256').update(SALT_PREFIX).digest('hex').slice(0, 16);
  const derived = crypto.scryptSync(String(plainText), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(plainText, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(String(plainText), salt, 64).toString('hex');
  const a = Buffer.from(derived, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function computeBankConfigHmac({ bankBin, accountNumber, accountHolderName }, secret) {
  const payload = `${String(bankBin).trim()}|${String(accountNumber).trim()}|${String(accountHolderName).trim().toUpperCase()}`;
  return crypto
    .createHmac('sha256', secret || 'default_bank_hmac_secret')
    .update(payload)
    .digest('hex');
}

export function computeWebhookHmac(rawPayloadString, secret) {
  return crypto
    .createHmac('sha256', secret || 'webhook_secret')
    .update(String(rawPayloadString))
    .digest('hex');
}

export function generateRandomToken(byteLength = 16) {
  return crypto.randomBytes(byteLength).toString('hex');
}

export function generateCode(prefix) {
  const ts = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}${ts}${rand}`;
}
