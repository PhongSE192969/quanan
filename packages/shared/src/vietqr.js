// ============================================================================
// TRÌNH TẠO MÃ VIETQR (EMVCo / NAPAS 247 DYNAMIC QR PAYLOAD & URL)
// ============================================================================

function formatTlv(id, value) {
  const str = String(value ?? '');
  const len = str.length.toString().padStart(2, '0');
  return `${id}${len}${str}`;
}

/**
 * Tính CRC16-CCITT (0xFFFF, polynomial 0x1021) theo chuẩn EMVCo VietQR
 */
export function computeEmvCrc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Chuẩn hóa nội dung chuyển khoản tiếng Việt không dấu (An toàn cho mọi ngân hàng)
 */
export function sanitizeTransferReference(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 25);
}

/**
 * Sinh chuỗi EMVCo VietQR chuẩn NAPAS 247 và URL ảnh VietQR
 */
export function buildVietQrPayload({
  bankBin,
  accountNumber,
  accountHolderName,
  amountVnd,
  paymentReference,
}) {
  if (!bankBin || !accountNumber) {
    throw new Error('Thiếu cấu hình ngân hàng thụ hưởng cho VietQR.');
  }
  const cleanAmount = Math.trunc(Number(amountVnd));
  if (!Number.isSafeInteger(cleanAmount) || cleanAmount <= 0) {
    throw new Error('Số tiền tạo mã VietQR phải là số nguyên dương.');
  }

  const cleanRef = sanitizeTransferReference(paymentReference);
  const cleanHolder = sanitizeTransferReference(accountHolderName || 'NHA HANG');

  // EMVCo Merchant Account Information (ID 38 - NAPAS VietQR)
  const guid = formatTlv('00', 'A000000727');
  const beneficiaryOrg = formatTlv('00', String(bankBin).trim()) + formatTlv('01', String(accountNumber).trim());
  const merchantAccount =
    guid + formatTlv('01', beneficiaryOrg) + formatTlv('02', 'QRIBFTTC');

  const additionalData = formatTlv('08', cleanRef);

  const rawBody =
    formatTlv('00', '01') + // Payload Format Indicator
    formatTlv('01', '12') + // Point of Initiation Method: 12 = Dynamic QR
    formatTlv('38', merchantAccount) +
    formatTlv('53', '704') + // Transaction Currency: 704 = VND
    formatTlv('54', String(cleanAmount)) +
    formatTlv('58', 'VN') +
    formatTlv('59', cleanHolder.slice(0, 25)) +
    formatTlv('62', additionalData) +
    '6304';

  const crc = computeEmvCrc16(rawBody);
  const emvPayload = `${rawBody}${crc}`;

  // URL hiển thị VietQR chuẩn (Hỗ trợ cả render offline bằng thư viện qrcode từ emvPayload)
  const quickLinkUrl = `https://img.vietqr.io/image/${encodeURIComponent(bankBin)}-${encodeURIComponent(
    accountNumber
  )}-compact2.png?amount=${cleanAmount}&addInfo=${encodeURIComponent(cleanRef)}&accountName=${encodeURIComponent(
    cleanHolder
  )}`;

  return {
    bankBin: String(bankBin).trim(),
    accountNumber: String(accountNumber).trim(),
    accountHolderName: cleanHolder,
    amountVnd: cleanAmount,
    paymentReference: cleanRef,
    emvPayload,
    quickLinkUrl,
  };
}
