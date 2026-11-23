// ============================================================================
// CORE BUSINESS LOGIC SERVICE — QR SMART RESTAURANT
// Đảm nhiệm toàn bộ quy trình: Đặt món QR, Phiên bàn, Bếp, Hóa đơn,
// Đối soát tiền mặt 3 bước, VietQR, Quản lý ca & Báo cáo tài chính sổ cái.
// ============================================================================

import crypto from 'node:crypto';
import QRCode from 'qrcode';
import {
  ROLES,
  TABLE_STATUS,
  SESSION_STATUS,
  MENU_AVAILABILITY,
  ORDER_STATUS,
  BILL_STATUS,
  PAYMENT_METHOD,
  CASH_DECLARATION_STATUS,
  BANK_TRANSFER_STATUS,
  SHIFT_STATUS,
  CASH_MOVEMENT_TYPE,
  VIETNAMESE_BANKS,
  calculateCustomerCashDeclaration,
  calculateStaffCashConfirmation,
  calculateShiftReconciliation,
  calculateDenominationTotal,
  buildVietQrPayload,
  formatVnd,
  assertNonNegativeVnd,
} from '@qr-restaurant/shared';
import { dbStore } from '../db/repository.js';
import { AppError, signStaffToken } from '../middleware/auth.js';
import {
  verifyPassword,
  hashPassword,
  computeBankConfigHmac,
  generateRandomToken,
  generateCode,
} from '../utils/crypto.js';
import { env } from '../config/env.js';
import { socketHub } from '../realtime/socketHub.js';

// ============================================================================
// HELPER: TÍNH LẠI TỔNG TIỀN HÓA ĐƠN TỪ CÁC MÓN HỢP LỆ TRONG PHIÊN BÀN
// ============================================================================
function recomputeBillTotalsInTx(tx, tableSessionId) {
  const bill = tx.bills.find((b) => b.tableSessionId === tableSessionId);
  if (!bill) return null;

  const sessionOrders = tx.orders.filter(
    (o) => o.tableSessionId === tableSessionId && o.status !== ORDER_STATUS.CANCELLED
  );
  const validOrderIds = new Set(sessionOrders.map((o) => o.id));

  const validItems = tx.orderItems.filter(
    (oi) => validOrderIds.has(oi.orderId) && oi.status !== ORDER_STATUS.CANCELLED
  );

  const subtotalVnd = validItems.reduce((sum, item) => sum + item.lineTotalVnd, 0);
  const discountVnd = Math.min(bill.discountVnd || 0, subtotalVnd);
  const taxableBase = Math.max(0, subtotalVnd - discountVnd);

  const taxRate = tx.restaurant.taxRatePercent || 0;
  const serviceRate = tx.restaurant.serviceChargePercent || 0;

  const taxVnd = Math.round((taxableBase * taxRate) / 100);
  const serviceChargeVnd = Math.round((taxableBase * serviceRate) / 100);
  const totalAmountVnd = taxableBase + taxVnd + serviceChargeVnd;
  const balanceDueVnd = Math.max(0, totalAmountVnd - (bill.paidAmountVnd || 0));

  bill.subtotalVnd = subtotalVnd;
  bill.discountVnd = discountVnd;
  bill.taxVnd = taxVnd;
  bill.serviceChargeVnd = serviceChargeVnd;
  bill.totalAmountVnd = totalAmountVnd;
  bill.balanceDueVnd = balanceDueVnd;
  bill.version = (bill.version || 1) + 1;
  bill.updatedAt = new Date().toISOString();

  return bill;
}

function getActiveOpenShiftInTx(tx) {
  return tx.shifts.find((s) => s.status === SHIFT_STATUS.OPEN) || null;
}

function recomputeShiftExpectedCashInTx(tx, shift) {
  const calc = calculateShiftReconciliation({
    openingCashBalanceVnd: shift.openingCashBalanceVnd,
    confirmedNetCashCollectionsVnd: shift.confirmedNetCashCollectionsVnd,
    otherCashInflowsVnd: shift.otherCashInflowsVnd,
    cashRefundsVnd: shift.cashRefundsVnd,
    authorizedCashExpensesVnd: shift.authorizedCashExpensesVnd,
    cashTransfersOutVnd: shift.cashTransfersOutVnd,
    actualCountedCashVnd: shift.actualCountedCashVnd ?? shift.openingCashBalanceVnd,
  });
  shift.expectedClosingCashVnd = calc.expectedClosingCashVnd;
  return shift;
}

// ============================================================================
// 1. AUTHENTICATION & USER MANAGEMENT
// ============================================================================

export function loginStaff({ username, password, ipAddress = '127.0.0.1' }) {
  const cleanUser = String(username || '').trim().toLowerCase();
  const user = dbStore.state.users.find((u) => u.username.toLowerCase() === cleanUser);

  if (!user || !verifyPassword(password, user.passwordHash)) {
    dbStore.appendAuditLog(dbStore.state, {
      actionCode: 'STAFF_LOGIN_FAILED',
      entityType: 'USER',
      entityId: cleanUser || 'unknown',
      reasonVi: 'Sai tên đăng nhập hoặc mật khẩu',
      ipAddress,
    });
    throw new AppError('Tên đăng nhập hoặc mật khẩu không chính xác.', 401, 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new AppError('Tài khoản này đã bị vô hiệu hóa. Vui lòng liên hệ Chủ quán.', 403, 'USER_DISABLED');
  }

  const token = signStaffToken(user);

  dbStore.appendAuditLog(dbStore.state, {
    actionCode: 'STAFF_LOGIN_SUCCESS',
    entityType: 'USER',
    entityId: user.id,
    actorUserId: user.id,
    actorRole: user.roleCode,
    ipAddress,
  });

  return {
    token,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      roleCode: user.roleCode,
    },
  };
}

export function listEmployees() {
  return dbStore.state.users.map((u) => ({
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    roleCode: u.roleCode,
    isActive: u.isActive,
    isTestRecord: u.isTestRecord,
    createdAt: u.createdAt,
  }));
}

export async function createEmployee({ username, fullName, password, pin, roleCode, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const cleanUsername = String(username || '').trim().toLowerCase();
    if (!cleanUsername || cleanUsername.length < 3) {
      throw new AppError('Tên đăng nhập phải có ít nhất 3 ký tự.', 400);
    }
    if (tx.users.some((u) => u.username.toLowerCase() === cleanUsername)) {
      throw new AppError(`Tên đăng nhập "${cleanUsername}" đã tồn tại.`, 409, 'DUPLICATE_USERNAME');
    }
    if (!Object.values(ROLES).includes(roleCode) || roleCode === ROLES.CUSTOMER) {
      throw new AppError('Vai trò nhân viên không hợp lệ.', 400);
    }

    const newUser = {
      id: `usr-${crypto.randomUUID()}`,
      username: cleanUsername,
      fullName: String(fullName || '').trim(),
      passwordHash: hashPassword(password || 'Staff@123'),
      pinHash: pin ? hashPassword(pin) : null,
      roleCode,
      isActive: true,
      isTestRecord: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    tx.users.push(newUser);
    dbStore.appendAuditLog(tx, {
      actionCode: 'EMPLOYEE_CREATED',
      entityType: 'USER',
      entityId: newUser.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      newState: { username: newUser.username, fullName: newUser.fullName, roleCode: newUser.roleCode },
    });

    return {
      id: newUser.id,
      username: newUser.username,
      fullName: newUser.fullName,
      roleCode: newUser.roleCode,
      isActive: newUser.isActive,
    };
  });
}

export async function updateEmployeeStatus({ userId, isActive, roleCode, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const target = tx.users.find((u) => u.id === userId);
    if (!target) throw new AppError('Không tìm thấy nhân viên.', 404);
    if (target.id === actorUser.id && isActive === false) {
      throw new AppError('Bạn không thể tự khóa tài khoản của chính mình.', 400);
    }

    const prev = { isActive: target.isActive, roleCode: target.roleCode };
    if (typeof isActive === 'boolean') target.isActive = isActive;
    if (roleCode && Object.values(ROLES).includes(roleCode)) target.roleCode = roleCode;
    target.updatedAt = new Date().toISOString();

    dbStore.appendAuditLog(tx, {
      actionCode: 'EMPLOYEE_UPDATED',
      entityType: 'USER',
      entityId: target.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      previousState: prev,
      newState: { isActive: target.isActive, roleCode: target.roleCode },
    });

    return {
      id: target.id,
      username: target.username,
      fullName: target.fullName,
      roleCode: target.roleCode,
      isActive: target.isActive,
    };
  });
}

// ============================================================================
// 2. RESTAURANT SETTINGS & OWNER-LOCKED VIETQR BANK CONFIGURATION
// ============================================================================

export function getRestaurantSettings() {
  const bank = dbStore.state.bankConfigs.find((b) => b.isActive) || dbStore.state.bankConfigs[0];
  return {
    restaurant: dbStore.state.restaurant,
    activeBankConfig: bank
      ? {
          id: bank.id,
          bankBin: bank.bankBin,
          bankShortName: bank.bankShortName,
          bankFullName: bank.bankFullName,
          accountNumber: bank.accountNumber,
          accountHolderName: bank.accountHolderName,
          updatedAt: bank.updatedAt,
        }
      : null,
    supportedBanks: VIETNAMESE_BANKS,
  };
}

export async function updateRestaurantSettings({ payload, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const prev = structuredClone(tx.restaurant);
    if (payload.name) tx.restaurant.name = String(payload.name).trim();
    if (payload.address) tx.restaurant.address = String(payload.address).trim();
    if (payload.phone) tx.restaurant.phone = String(payload.phone).trim();
    if (typeof payload.taxRatePercent === 'number') {
      tx.restaurant.taxRatePercent = Math.max(0, Math.min(30, Math.trunc(payload.taxRatePercent)));
    }
    if (typeof payload.serviceChargePercent === 'number') {
      tx.restaurant.serviceChargePercent = Math.max(0, Math.min(30, Math.trunc(payload.serviceChargePercent)));
    }
    if (typeof payload.requireStaffTableActivation === 'boolean') {
      tx.restaurant.requireStaffTableActivation = payload.requireStaffTableActivation;
    }
    if (typeof payload.blindCashCountEnabled === 'boolean') {
      tx.restaurant.blindCashCountEnabled = payload.blindCashCountEnabled;
    }
    if (typeof payload.managerDiscrepancyLimitVnd === 'number') {
      tx.restaurant.managerDiscrepancyLimitVnd = Math.max(0, Math.trunc(payload.managerDiscrepancyLimitVnd));
    }
    tx.restaurant.updatedAt = new Date().toISOString();

    dbStore.appendAuditLog(tx, {
      actionCode: 'RESTAURANT_SETTINGS_UPDATED',
      entityType: 'RESTAURANT',
      entityId: tx.restaurant.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      previousState: prev,
      newState: tx.restaurant,
    });

    return tx.restaurant;
  });
}

/**
 * Thay đổi tài khoản ngân hàng nhận VietQR — CHỈ DUY NHẤT OWNER ĐƯỢC PHÉP + XÁC THỰC MẬT KHẨU
 * Nếu Manager hoặc Staff cố tình gọi API này, chặn ngay lập tức và ghi cảnh báo bảo mật!
 */
export async function updateReceivingBankConfig({
  bankBin,
  accountNumber,
  accountHolderName,
  ownerPassword,
  actorUser,
  ipAddress = '127.0.0.1',
}) {
  return dbStore.withTransaction(async (tx) => {
    if (actorUser.roleCode !== ROLES.OWNER) {
      dbStore.appendAuditLog(tx, {
        actionCode: 'SECURITY_VIOLATION_BANK_CONFIG_ATTEMPT',
        entityType: 'BANK_ACCOUNT_CONFIG',
        entityId: 'active',
        actorUserId: actorUser.id,
        actorRole: actorUser.roleCode,
        reasonVi: `CẢNH BÁO BẢO MẬT: Tài khoản ${actorUser.username} (${actorUser.roleCode}) cố tình thay đổi số tài khoản ngân hàng thụ hưởng VietQR!`,
        ipAddress,
      });
      socketHub.emitEvent(
        'security:alert',
        {
          message: `CẢNH BÁO: ${actorUser.fullName} (${actorUser.roleCode}) vừa cố gắng thay đổi tài khoản ngân hàng nhận tiền!`,
        },
        [`role:${ROLES.OWNER}`]
      );
      throw new AppError(
        'CHẶN BẢO MẬT: Chỉ Chủ nhà hàng (OWNER) mới có thẩm quyền thay đổi tài khoản ngân hàng nhận tiền VietQR!',
        403,
        'BANK_CONFIG_OWNER_ONLY'
      );
    }

    const ownerRecord = tx.users.find((u) => u.id === actorUser.id);
    if (!ownerPassword || !verifyPassword(ownerPassword, ownerRecord?.passwordHash)) {
      throw new AppError(
        'Vui lòng nhập đúng mật khẩu Chủ nhà hàng để xác nhận thay đổi tài khoản ngân hàng thụ hưởng.',
        401,
        'OWNER_PASSWORD_REQUIRED'
      );
    }

    const bankMeta = VIETNAMESE_BANKS.find((b) => b.bin === String(bankBin).trim()) || {
      bin: String(bankBin).trim(),
      shortName: 'Ngân hàng VN',
      fullName: 'Ngân hàng TMCP Việt Nam',
    };

    const cleanAcc = String(accountNumber || '').replace(/\s+/g, '');
    const cleanHolder = String(accountHolderName || '').trim().toUpperCase();
    if (!cleanAcc || cleanAcc.length < 6 || !cleanHolder) {
      throw new AppError('Số tài khoản hoặc tên chủ tài khoản ngân hàng không hợp lệ.', 400);
    }

    const prevBank = tx.bankConfigs.find((b) => b.isActive) || null;
    for (const b of tx.bankConfigs) {
      b.isActive = false;
    }

    const newConfig = {
      id: `bank-${crypto.randomUUID()}`,
      restaurantId: tx.restaurant.id,
      bankBin: bankMeta.bin,
      bankShortName: bankMeta.shortName,
      bankFullName: bankMeta.fullName,
      accountNumber: cleanAcc,
      accountHolderName: cleanHolder,
      isActive: true,
      integrityHmac: computeBankConfigHmac(
        { bankBin: bankMeta.bin, accountNumber: cleanAcc, accountHolderName: cleanHolder },
        env.BANK_CONFIG_HMAC_SECRET
      ),
      updatedByUserId: actorUser.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    tx.bankConfigs.unshift(newConfig);

    dbStore.appendAuditLog(tx, {
      actionCode: 'OWNER_BANK_ACCOUNT_UPDATED',
      entityType: 'BANK_ACCOUNT_CONFIG',
      entityId: newConfig.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      previousState: prevBank
        ? {
            bankShortName: prevBank.bankShortName,
            accountNumber: prevBank.accountNumber,
            accountHolderName: prevBank.accountHolderName,
          }
        : null,
      newState: {
        bankShortName: newConfig.bankShortName,
        accountNumber: newConfig.accountNumber,
        accountHolderName: newConfig.accountHolderName,
      },
      reasonVi: 'Chủ quán cập nhật tài khoản thụ hưởng VietQR',
      ipAddress,
    });

    return newConfig;
  });
}

// ============================================================================
// 3. MENU & REAL-TIME FOOD AVAILABILITY MANAGEMENT
// ============================================================================

export function getCustomerMenu() {
  const categories = dbStore.state.menuCategories
    .filter((c) => c.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  // Khách hàng chỉ thấy các món đang hiển thị (AVAILABLE và TEMP_UNAVAILABLE), ẩn DISCONTINUED
  const items = dbStore.state.menuItems.filter(
    (m) => m.isVisible && m.availabilityStatus !== MENU_AVAILABILITY.DISCONTINUED
  );

  return {
    restaurant: {
      name: dbStore.state.restaurant.name,
      address: dbStore.state.restaurant.address,
      phone: dbStore.state.restaurant.phone,
    },
    categories,
    items,
  };
}

export function getAdminMenu() {
  return {
    categories: [...dbStore.state.menuCategories].sort((a, b) => a.sortOrder - b.sortOrder),
    items: dbStore.state.menuItems,
    availabilityLogs: dbStore.state.menuAvailabilityLogs.slice(0, 50),
  };
}

export async function createMenuCategory({ code, nameVi, sortOrder = 10, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const cleanName = String(nameVi || '').trim();
    if (!cleanName || cleanName.length < 2) {
      throw new AppError('Tên danh mục món ăn phải có ít nhất 2 ký tự.', 400);
    }
    const cleanCode =
      String(code || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_') || generateCode('CAT_');

    if (tx.menuCategories.some((c) => c.code === cleanCode)) {
      throw new AppError(`Mã danh mục "${cleanCode}" đã tồn tại.`, 409);
    }

    const nowIso = new Date().toISOString();
    const category = {
      id: `cat-${crypto.randomUUID()}`,
      restaurantId: tx.restaurant.id,
      code: cleanCode,
      nameVi: cleanName,
      sortOrder: Number(sortOrder) || tx.menuCategories.length + 1,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    tx.menuCategories.push(category);

    dbStore.appendAuditLog(tx, {
      actionCode: 'MENU_CATEGORY_CREATED',
      entityType: 'MENU_CATEGORY',
      entityId: category.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      newState: category,
    });

    socketHub.emitEvent('menu:updated', { category });
    return category;
  });
}

export async function createOrUpdateMenuItem({ itemId, payload, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const priceVnd = Math.trunc(Number(payload.priceVnd));
    assertNonNegativeVnd(priceVnd, 'Giá món ăn');

    const category = tx.menuCategories.find((c) => c.id === payload.categoryId);
    if (!category) {
      throw new AppError('Danh mục món ăn không tồn tại.', 400);
    }

    if (!itemId) {
      const sku =
        String(payload.sku || '').trim().toUpperCase() || generateCode('MON-');
      if (tx.menuItems.some((m) => m.sku === sku)) {
        throw new AppError(`Mã món (SKU) "${sku}" đã tồn tại.`, 409);
      }

      const newItem = {
        id: `item-${crypto.randomUUID()}`,
        restaurantId: tx.restaurant.id,
        categoryId: category.id,
        sku,
        nameVi: String(payload.nameVi || '').trim(),
        descriptionVi: String(payload.descriptionVi || '').trim(),
        priceVnd,
        imageUrl:
          payload.imageUrl ||
          'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=600&q=80',
        availabilityStatus: payload.availabilityStatus || MENU_AVAILABILITY.AVAILABLE,
        isVisible: payload.availabilityStatus !== MENU_AVAILABILITY.DISCONTINUED,
        prepTimeMinutes: Number(payload.prepTimeMinutes || 10),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      tx.menuItems.push(newItem);
      dbStore.appendAuditLog(tx, {
        actionCode: 'MENU_ITEM_CREATED',
        entityType: 'MENU_ITEM',
        entityId: newItem.id,
        actorUserId: actorUser.id,
        actorRole: actorUser.roleCode,
        newState: newItem,
      });

      socketHub.emitEvent('menu:updated', { item: newItem });
      return newItem;
    }

    const existing = tx.menuItems.find((m) => m.id === itemId);
    if (!existing) throw new AppError('Không tìm thấy món ăn cần cập nhật.', 404);

    const prevSnapshot = structuredClone(existing);
    existing.categoryId = category.id;
    if (payload.nameVi) existing.nameVi = String(payload.nameVi).trim();
    if (payload.descriptionVi !== undefined) existing.descriptionVi = String(payload.descriptionVi).trim();
    existing.priceVnd = priceVnd;
    if (payload.imageUrl) existing.imageUrl = payload.imageUrl;
    if (payload.prepTimeMinutes) existing.prepTimeMinutes = Number(payload.prepTimeMinutes);
    if (payload.availabilityStatus && Object.values(MENU_AVAILABILITY).includes(payload.availabilityStatus)) {
      if (existing.availabilityStatus !== payload.availabilityStatus) {
        tx.menuAvailabilityLogs.unshift({
          id: `mal-${crypto.randomUUID()}`,
          menuItemId: existing.id,
          previousStatus: existing.availabilityStatus,
          newStatus: payload.availabilityStatus,
          changedByUserId: actorUser.id,
          reasonNote: payload.reasonNote || 'Cập nhật từ trang quản lý thực đơn',
          changedAt: new Date().toISOString(),
        });
      }
      existing.availabilityStatus = payload.availabilityStatus;
      existing.isVisible = payload.availabilityStatus !== MENU_AVAILABILITY.DISCONTINUED;
    }
    existing.updatedAt = new Date().toISOString();

    dbStore.appendAuditLog(tx, {
      actionCode: 'MENU_ITEM_UPDATED',
      entityType: 'MENU_ITEM',
      entityId: existing.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      previousState: prevSnapshot,
      newState: existing,
    });

    socketHub.emitEvent('menu:updated', { item: existing });
    return existing;
  });
}

export async function updateMenuItemAvailability({ itemId, availabilityStatus, reasonNote, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const item = tx.menuItems.find((m) => m.id === itemId);
    if (!item) throw new AppError('Không tìm thấy món ăn.', 404);
    if (!Object.values(MENU_AVAILABILITY).includes(availabilityStatus)) {
      throw new AppError('Trạng thái tình trạng món không hợp lệ.', 400);
    }

    const previousStatus = item.availabilityStatus;
    item.availabilityStatus = availabilityStatus;
    item.isVisible = availabilityStatus !== MENU_AVAILABILITY.DISCONTINUED;
    item.updatedAt = new Date().toISOString();

    const logEntry = {
      id: `mal-${crypto.randomUUID()}`,
      menuItemId: item.id,
      previousStatus,
      newStatus: availabilityStatus,
      changedByUserId: actorUser.id,
      reasonNote: reasonNote || 'Thay đổi nhanh tình trạng món',
      changedAt: new Date().toISOString(),
    };
    tx.menuAvailabilityLogs.unshift(logEntry);

    dbStore.appendAuditLog(tx, {
      actionCode: 'MENU_AVAILABILITY_CHANGED',
      entityType: 'MENU_ITEM',
      entityId: item.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      previousState: { availabilityStatus: previousStatus },
      newState: { availabilityStatus },
      reasonVi: logEntry.reasonNote,
    });

    socketHub.emitEvent('menu:availability_changed', {
      menuItemId: item.id,
      nameVi: item.nameVi,
      availabilityStatus,
    });

    return { item, logEntry };
  });
}

// ============================================================================
// 4. TABLE QR CODE & DINING SESSION LIFECYCLE
// ============================================================================

export async function listTablesWithQrAndSession(baseUrl = env.PUBLIC_RESTAURANT_BASE_URL) {
  const results = [];
  for (const table of dbStore.state.tables) {
    const activeSession = table.activeSessionId
      ? dbStore.state.tableSessions.find((s) => s.id === table.activeSessionId)
      : null;
    const activeBill = activeSession
      ? dbStore.state.bills.find((b) => b.tableSessionId === activeSession.id)
      : null;
    const pendingCashDeclaration = activeBill
      ? dbStore.state.cashDeclarations.find(
          (d) =>
            d.billId === activeBill.id &&
            [CASH_DECLARATION_STATUS.DECLARED, CASH_DECLARATION_STATUS.HANDOVER_CLAIMED].includes(d.status)
        )
      : null;
    const pendingBankTransfer = activeBill
      ? dbStore.state.bankTransfers.find(
          (t) =>
            t.billId === activeBill.id &&
            [
              BANK_TRANSFER_STATUS.PENDING_VERIFICATION,
              BANK_TRANSFER_STATUS.CUSTOMER_CLAIMED_TRANSFERRED,
            ].includes(t.status)
        )
      : null;

    const qrScanUrl = `${baseUrl}/m/table/${encodeURIComponent(table.tableCode)}?k=${encodeURIComponent(
      table.qrSecretToken
    )}`;
    const qrDataUrl = await QRCode.toDataURL(qrScanUrl, {
      margin: 1,
      width: 240,
    });

    results.push({
      ...table,
      qrScanUrl,
      qrDataUrl,
      activeSession: activeSession || null,
      activeBill: activeBill || null,
      pendingCashDeclaration: pendingCashDeclaration || null,
      pendingBankTransfer: pendingBankTransfer || null,
    });
  }
  return results;
}

/**
 * Quản trị viên / Quản lý tạo bàn ăn mới kèm mã QR bảo mật duy nhất
 */
export async function createRestaurantTable({
  tableCode,
  tableNameVi,
  areaNameVi = 'Khu Sảnh Chính (Tầng 1)',
  seatCapacity = 4,
  actorUser,
}) {
  return dbStore.withTransaction(async (tx) => {
    const cleanCode = String(tableCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    if (!cleanCode || cleanCode.length < 2) {
      throw new AppError('Mã bàn phải có ít nhất 2 ký tự (VD: A06, B04, VIP03).', 400);
    }
    if (tx.tables.some((t) => t.tableCode.toUpperCase() === cleanCode)) {
      throw new AppError(`Mã bàn "${cleanCode}" đã tồn tại trong nhà hàng.`, 409, 'DUPLICATE_TABLE_CODE');
    }

    const nowIso = new Date().toISOString();
    const newTable = {
      id: `tbl-${crypto.randomUUID()}`,
      restaurantId: tx.restaurant.id,
      tableCode: cleanCode,
      tableNameVi: String(tableNameVi || `Bàn ${cleanCode}`).trim(),
      areaNameVi: String(areaNameVi || 'Khu Sảnh Chính').trim(),
      seatCapacity: Math.max(1, Math.min(30, Math.trunc(Number(seatCapacity) || 4))),
      qrSecretToken: `qrtok_${cleanCode.toLowerCase()}_${generateRandomToken(6)}`,
      status: TABLE_STATUS.IDLE,
      activeSessionId: null,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    tx.tables.push(newTable);

    dbStore.appendAuditLog(tx, {
      actionCode: 'RESTAURANT_TABLE_CREATED',
      entityType: 'RESTAURANT_TABLE',
      entityId: newTable.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      newState: {
        tableCode: newTable.tableCode,
        tableNameVi: newTable.tableNameVi,
        areaNameVi: newTable.areaNameVi,
        seatCapacity: newTable.seatCapacity,
      },
    });

    socketHub.emitEvent('table:created', { table: newTable });
    return newTable;
  });
}

/**
 * Xoay / Tạo mới khóa bảo mật QR của bàn (Chống dán đè hoặc rò rỉ link QR cũ)
 */
export async function regenerateTableQrToken({ tableId, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const table = tx.tables.find((t) => t.id === tableId);
    if (!table) throw new AppError('Không tìm thấy bàn ăn.', 404);

    const oldToken = table.qrSecretToken;
    table.qrSecretToken = `qrtok_${table.tableCode.toLowerCase()}_${generateRandomToken(6)}`;
    table.updatedAt = new Date().toISOString();

    dbStore.appendAuditLog(tx, {
      actionCode: 'TABLE_QR_TOKEN_REGENERATED',
      entityType: 'RESTAURANT_TABLE',
      entityId: table.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      previousState: { qrSecretToken: oldToken },
      newState: { qrSecretToken: table.qrSecretToken },
      reasonVi: 'Tạo lại mã QR bảo mật mới cho bàn ăn',
    });

    return table;
  });
}

/**
 * Khách hàng quét mã QR tại bàn -> Xác thực qrSecretToken -> Tham gia hoặc khởi tạo Phiên bàn (TableSession)
 * Tuyệt đối không cho phép khách cũ truy cập vào phiên đã đóng (CLOSED) hoặc phiên của lượt khách sau!
 */
export async function scanTableQrOrLoadSession({
  tableCode,
  qrSecretToken,
  existingSessionId = null,
  existingAccessToken = null,
}) {
  return dbStore.withTransaction(async (tx) => {
    // Nếu khách truy cập lại bằng link phiên cũ đã lưu
    if (existingSessionId) {
      const requestedSession = tx.tableSessions.find((s) => s.id === existingSessionId);
      if (!requestedSession) {
        throw new AppError('Phiên phục vụ không tồn tại.', 404, 'SESSION_NOT_FOUND');
      }
      if (requestedSession.customerAccessToken !== existingAccessToken) {
        throw new AppError(
          'Mã truy cập phiên bàn không hợp lệ. Vui lòng quét lại mã QR trực tiếp tại bàn.',
          403,
          'INVALID_SESSION_TOKEN'
        );
      }
      if ([SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED].includes(requestedSession.status)) {
        throw new AppError(
          `Phiên phục vụ ${requestedSession.sessionCode} đã kết thúc và đóng sổ. Quý khách vui lòng quét lại mã QR tại bàn nếu bắt đầu lượt dùng bữa mới.`,
          410,
          'SESSION_ALREADY_CLOSED'
        );
      }
      const sessionTable = tx.tables.find((t) => t.id === requestedSession.tableId);
      return buildCustomerSessionBundleInTx(tx, sessionTable, requestedSession);
    }

    const cleanCode = String(tableCode || '').trim().toUpperCase();
    const table = tx.tables.find((t) => t.tableCode.toUpperCase() === cleanCode);

    if (!table || !table.isActive) {
      throw new AppError('Không tìm thấy bàn ăn này trong hệ thống.', 404, 'TABLE_NOT_FOUND');
    }

    // Khi quét mã QR vật lý tại bàn, kiểm tra qrSecretToken để chống đoán URL từ xa (/table/A01, /table/A02...)
    if (!qrSecretToken || qrSecretToken !== table.qrSecretToken) {
      throw new AppError(
        'Mã bảo mật QR của bàn không hợp lệ hoặc đã được thay mới. Vui lòng quét đúng mã QR đặt trên bàn.',
        403,
        'INVALID_TABLE_QR_TOKEN'
      );
    }

    // Kiểm tra bàn đang có phiên mở hay chưa
    let activeSession = table.activeSessionId
      ? tx.tableSessions.find(
          (s) =>
            s.id === table.activeSessionId &&
            ![SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED].includes(s.status)
        )
      : null;

    if (!activeSession) {
      const activeShift = getActiveOpenShiftInTx(tx);
      const initialStatus = tx.restaurant.requireStaffTableActivation
        ? SESSION_STATUS.PENDING_ACTIVATION
        : SESSION_STATUS.ACTIVE;
      const nowIso = new Date().toISOString();

      activeSession = {
        id: `sess-${crypto.randomUUID()}`,
        sessionCode: `${table.tableCode}-${generateCode('S')}`,
        tableId: table.id,
        tableCode: table.tableCode,
        status: initialStatus,
        customerCount: 2,
        customerAccessToken: `cst_${generateRandomToken(16)}`,
        activationPin: String(Math.floor(1000 + Math.random() * 9000)),
        activatedByUserId: null,
        openedInShiftId: activeShift ? activeShift.id : null,
        closedInShiftId: null,
        openedAt: nowIso,
        activatedAt: initialStatus === SESSION_STATUS.ACTIVE ? nowIso : null,
        closedAt: null,
        isTestRecord: false,
      };

      tx.tableSessions.push(activeSession);

      const newBill = {
        id: `bill-${crypto.randomUUID()}`,
        billCode: generateCode('HD'),
        tableSessionId: activeSession.id,
        tableCode: table.tableCode,
        status: BILL_STATUS.OPEN_DRAFT,
        subtotalVnd: 0,
        discountVnd: 0,
        discountReason: null,
        taxVnd: 0,
        serviceChargeVnd: 0,
        totalAmountVnd: 0,
        paidAmountVnd: 0,
        refundedAmountVnd: 0,
        balanceDueVnd: 0,
        openedInShiftId: activeShift ? activeShift.id : null,
        settledInShiftId: null,
        version: 1,
        lockedAt: null,
        paidAt: null,
        isTestRecord: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      tx.bills.push(newBill);
      table.activeSessionId = activeSession.id;
      table.status = TABLE_STATUS.OCCUPIED;
      table.updatedAt = nowIso;

      dbStore.appendAuditLog(tx, {
        actionCode: 'TABLE_SESSION_OPENED_BY_QR',
        entityType: 'TABLE_SESSION',
        entityId: activeSession.id,
        tableSessionId: activeSession.id,
        shiftId: activeShift?.id || null,
        newState: {
          sessionCode: activeSession.sessionCode,
          tableCode: table.tableCode,
          status: activeSession.status,
        },
      });

      socketHub.emitEvent('table:session_opened', {
        tableCode: table.tableCode,
        tableSessionId: activeSession.id,
        sessionCode: activeSession.sessionCode,
        status: activeSession.status,
      });
    }

    return buildCustomerSessionBundleInTx(tx, table, activeSession);
  });
}

function buildCustomerSessionBundleInTx(tx, table, session) {
  const bill = tx.bills.find((b) => b.tableSessionId === session.id) || null;
  const orders = tx.orders
    .filter((o) => o.tableSessionId === session.id)
    .map((order) => ({
      ...order,
      items: tx.orderItems.filter((oi) => oi.orderId === order.id),
    }));

  const cashDeclarations = bill
    ? tx.cashDeclarations.filter((d) => d.billId === bill.id)
    : [];
  const cashConfirmations = bill
    ? tx.cashConfirmations.filter((c) => c.billId === bill.id)
    : [];
  const bankTransfers = bill
    ? tx.bankTransfers.filter((t) => t.billId === bill.id)
    : [];

  return {
    table: {
      id: table.id,
      tableCode: table.tableCode,
      tableNameVi: table.tableNameVi,
      areaNameVi: table.areaNameVi,
      status: table.status,
    },
    session,
    bill,
    orders,
    cashDeclarations,
    cashConfirmations,
    bankTransfers,
  };
}

/**
 * Nhân viên kích hoạt bàn có khách thực tế hoặc xoay mã QR bàn mới
 */
export async function activateTableSessionByStaff({ tableSessionId, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const session = tx.tableSessions.find((s) => s.id === tableSessionId);
    if (!session) throw new AppError('Không tìm thấy phiên bàn.', 404);
    if ([SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED].includes(session.status)) {
      throw new AppError('Phiên bàn này đã đóng.', 400);
    }

    session.status = SESSION_STATUS.ACTIVE;
    session.activatedByUserId = actorUser.id;
    session.activatedAt = new Date().toISOString();

    // Chuyển các đơn SUBMITTED của phiên này sang ACCEPTED cho bếp
    const pendingOrders = tx.orders.filter(
      (o) => o.tableSessionId === session.id && o.status === ORDER_STATUS.SUBMITTED
    );
    for (const ord of pendingOrders) {
      ord.status = ORDER_STATUS.ACCEPTED;
      ord.acceptedAt = new Date().toISOString();
    }

    dbStore.appendAuditLog(tx, {
      actionCode: 'TABLE_SESSION_ACTIVATED_BY_STAFF',
      entityType: 'TABLE_SESSION',
      entityId: session.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      tableSessionId: session.id,
    });

    socketHub.emitEvent(
      'session:activated',
      { tableSessionId: session.id, tableCode: session.tableCode },
      ['staff:all', `session:${session.id}`]
    );

    return session;
  });
}

// ============================================================================
// 5. CUSTOMER ORDER SUBMISSION & KITCHEN ORDER MANAGEMENT
// ============================================================================

export async function submitCustomerOrder({
  tableSessionId,
  customerAccessToken,
  items,
  noteVi = '',
  idempotencyKey,
}) {
  if (!idempotencyKey) {
    throw new AppError('Thiếu mã chống trùng đơn (idempotencyKey).', 400, 'MISSING_IDEMPOTENCY_KEY');
  }

  // Kiểm tra Idempotency trước khi chạy
  const cached = dbStore.findIdempotency(idempotencyKey, `order:${tableSessionId}`);
  if (cached) {
    return {
      ...JSON.parse(cached.responseJson),
      idempotentReplay: true,
    };
  }

  return dbStore.withTransaction(async (tx) => {
    // Double-check idempotency bên trong mutex lock
    const cachedInside = dbStore.findIdempotency(idempotencyKey, `order:${tableSessionId}`);
    if (cachedInside) {
      return {
        ...JSON.parse(cachedInside.responseJson),
        idempotentReplay: true,
      };
    }

    const session = tx.tableSessions.find((s) => s.id === tableSessionId);
    if (!session) {
      throw new AppError('Không tìm thấy phiên phục vụ của bàn.', 404, 'SESSION_NOT_FOUND');
    }
    if (session.customerAccessToken !== customerAccessToken) {
      throw new AppError(
        'Phiên truy cập bàn không hợp lệ hoặc đã hết hạn. Vui lòng quét lại mã QR tại bàn.',
        403,
        'FORBIDDEN_SESSION_ACCESS'
      );
    }
    if ([SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED, SESSION_STATUS.PAID].includes(session.status)) {
      throw new AppError(
        'Phiên phục vụ này đã thanh toán hoặc đã đóng. Không thể đặt thêm món vào phiên cũ.',
        409,
        'SESSION_CLOSED_OR_PAID'
      );
    }

    const bill = tx.bills.find((b) => b.tableSessionId === session.id);
    if (!bill) {
      throw new AppError('Không tìm thấy hóa đơn của phiên bàn.', 404);
    }

    // CHẶN GỌI THÊM MÓN TỰ DO KHI HÓA ĐƠN ĐANG KHÓA ĐỂ THANH TOÁN (Edge Case #4)
    if (
      bill.status === BILL_STATUS.LOCKED_FOR_PAYMENT ||
      session.status === SESSION_STATUS.PAYMENT_IN_PROGRESS
    ) {
      throw new AppError(
        `Hóa đơn ${bill.billCode} (${formatVnd(
          bill.balanceDueVnd
        )}) đang trong quá trình chờ xác nhận thanh toán. Để gọi thêm món, vui lòng bấm "Mở khóa hóa đơn để gọi thêm món" trước!`,
        409,
        'BILL_LOCKED_FOR_PAYMENT'
      );
    }

    if (!Array.isArray(items) || items.length === 0) {
      throw new AppError('Giỏ hàng trống. Vui lòng chọn ít nhất 1 món ăn.', 400, 'EMPTY_ORDER_ITEMS');
    }

    const nowIso = new Date().toISOString();
    const existingBatches = tx.orders.filter((o) => o.tableSessionId === session.id).length;
    const orderId = `ord-${crypto.randomUUID()}`;
    const createdItems = [];
    let orderTotalVnd = 0;

    for (const reqItem of items) {
      const qty = Math.trunc(Number(reqItem.quantity));
      if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 50) {
        throw new AppError('Số lượng món đặt không hợp lệ (1 - 50).', 400, 'INVALID_QUANTITY');
      }

      const menuItem = tx.menuItems.find((m) => m.id === reqItem.menuItemId);
      if (!menuItem || !menuItem.isVisible) {
        throw new AppError('Món ăn không tồn tại hoặc đã ngừng kinh doanh.', 404, 'MENU_ITEM_NOT_FOUND');
      }
      if (menuItem.availabilityStatus !== MENU_AVAILABILITY.AVAILABLE) {
        throw new AppError(
          `Món "${menuItem.nameVi}" vừa chuyển sang trạng thái Tạm hết hàng. Vui lòng bỏ món này khỏi giỏ hàng.`,
          409,
          'MENU_ITEM_UNAVAILABLE',
          { menuItemId: menuItem.id, nameVi: menuItem.nameVi }
        );
      }

      // LUÔN LẤY GIÁ TỪ CƠ SỞ DỮ LIỆU SERVER & SNAPSHOT GIÁ TẠI THỜI ĐIỂM ĐẶT
      const unitPriceVndSnapshot = menuItem.priceVnd;
      const lineTotalVnd = unitPriceVndSnapshot * qty;
      orderTotalVnd += lineTotalVnd;

      createdItems.push({
        id: `oi-${crypto.randomUUID()}`,
        orderId,
        menuItemId: menuItem.id,
        itemNameViSnapshot: menuItem.nameVi,
        unitPriceVndSnapshot,
        quantity: qty,
        lineTotalVnd,
        specialNoteVi: reqItem.specialNoteVi ? String(reqItem.specialNoteVi).trim() : null,
        status:
          session.status === SESSION_STATUS.ACTIVE
            ? ORDER_STATUS.ACCEPTED
            : ORDER_STATUS.SUBMITTED,
        cancelledAt: null,
        cancelledByUserId: null,
        cancelReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const newOrder = {
      id: orderId,
      orderCode: generateCode('DH'),
      tableSessionId: session.id,
      tableCode: session.tableCode,
      batchNumber: existingBatches + 1,
      idempotencyKey,
      status:
        session.status === SESSION_STATUS.ACTIVE
          ? ORDER_STATUS.ACCEPTED
          : ORDER_STATUS.SUBMITTED,
      noteVi: noteVi ? String(noteVi).trim() : null,
      totalAmountVnd: orderTotalVnd,
      submittedAt: nowIso,
      acceptedAt: session.status === SESSION_STATUS.ACTIVE ? nowIso : null,
      readyAt: null,
      servedAt: null,
      cancelledAt: null,
      cancelledByUserId: null,
      cancelReason: null,
      isTestRecord: session.isTestRecord,
    };

    tx.orders.push(newOrder);
    tx.orderItems.push(...createdItems);

    if (session.status === SESSION_STATUS.BILL_REQUESTED) {
      session.status = SESSION_STATUS.ACTIVE;
      bill.status = BILL_STATUS.OPEN_DRAFT;
    }

    const updatedBill = recomputeBillTotalsInTx(tx, session.id);

    dbStore.appendAuditLog(tx, {
      actionCode: 'CUSTOMER_ORDER_SUBMITTED',
      entityType: 'ORDER',
      entityId: newOrder.id,
      tableSessionId: session.id,
      shiftId: session.openedInShiftId,
      newState: {
        orderCode: newOrder.orderCode,
        tableCode: session.tableCode,
        batchNumber: newOrder.batchNumber,
        totalAmountVnd: newOrder.totalAmountVnd,
        itemCount: createdItems.length,
      },
    });

    const responsePayload = {
      order: {
        ...newOrder,
        items: createdItems,
      },
      bill: updatedBill,
      sessionStatus: session.status,
    };

    dbStore.saveIdempotency(tx, idempotencyKey, `order:${tableSessionId}`, 201, responsePayload);

    socketHub.emitEvent(
      'order:new',
      {
        order: responsePayload.order,
        tableCode: session.tableCode,
        billTotalVnd: updatedBill.totalAmountVnd,
      },
      ['staff:all', `session:${session.id}`]
    );

    return responsePayload;
  });
}

export function listOrdersForKitchenAndStaff() {
  return dbStore.state.orders
    .map((order) => ({
      ...order,
      items: dbStore.state.orderItems.filter((oi) => oi.orderId === order.id),
    }))
    .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
}

export async function updateOrderStatus({ orderId, newStatus, actorUser, cancelReason = null }) {
  return dbStore.withTransaction(async (tx) => {
    const order = tx.orders.find((o) => o.id === orderId);
    if (!order) throw new AppError('Không tìm thấy đơn gọi món.', 404);
    if (!Object.values(ORDER_STATUS).includes(newStatus)) {
      throw new AppError('Trạng thái đơn không hợp lệ.', 400);
    }

    const session = tx.tableSessions.find((s) => s.id === order.tableSessionId);
    const bill = tx.bills.find((b) => b.tableSessionId === order.tableSessionId);

    if (newStatus === ORDER_STATUS.CANCELLED) {
      // Nếu hóa đơn đã thanh toán hoặc đã khóa thanh toán, chỉ Manager/Owner mới được hủy kèm lý do
      if (
        bill &&
        [BILL_STATUS.BILL_REQUESTED, BILL_STATUS.LOCKED_FOR_PAYMENT, BILL_STATUS.PAID].includes(bill.status) &&
        ![ROLES.MANAGER, ROLES.OWNER].includes(actorUser.roleCode)
      ) {
        throw new AppError(
          'Hóa đơn đã xuất hoặc đang thanh toán. Chỉ Quản lý hoặc Chủ quán mới được phép hủy đơn/món!',
          403,
          'MANAGER_REQUIRED_FOR_POST_BILL_CANCEL'
        );
      }
      if (!cancelReason || String(cancelReason).trim().length < 3) {
        throw new AppError('Bắt buộc nhập lý do khi hủy đơn gọi món.', 400, 'CANCEL_REASON_REQUIRED');
      }
    }

    const prevStatus = order.status;
    const nowIso = new Date().toISOString();
    order.status = newStatus;

    if (newStatus === ORDER_STATUS.ACCEPTED) {
      order.acceptedAt = nowIso;
      if (session && session.status === SESSION_STATUS.PENDING_ACTIVATION) {
        session.status = SESSION_STATUS.ACTIVE;
        session.activatedByUserId = actorUser.id;
        session.activatedAt = nowIso;
      }
    } else if (newStatus === ORDER_STATUS.READY) {
      order.readyAt = nowIso;
    } else if (newStatus === ORDER_STATUS.SERVED) {
      order.servedAt = nowIso;
    } else if (newStatus === ORDER_STATUS.CANCELLED) {
      order.cancelledAt = nowIso;
      order.cancelledByUserId = actorUser.id;
      order.cancelReason = String(cancelReason).trim();
    }

    // Đồng bộ trạng thái các món con chưa bị hủy
    const orderItems = tx.orderItems.filter((oi) => oi.orderId === order.id);
    for (const oi of orderItems) {
      if (oi.status !== ORDER_STATUS.CANCELLED) {
        oi.status = newStatus;
        if (newStatus === ORDER_STATUS.CANCELLED) {
          oi.cancelledAt = nowIso;
          oi.cancelledByUserId = actorUser.id;
          oi.cancelReason = order.cancelReason;
        }
        oi.updatedAt = nowIso;
      }
    }

    const updatedBill = recomputeBillTotalsInTx(tx, order.tableSessionId);

    dbStore.appendAuditLog(tx, {
      actionCode: newStatus === ORDER_STATUS.CANCELLED ? 'ORDER_CANCELLED' : 'ORDER_STATUS_UPDATED',
      entityType: 'ORDER',
      entityId: order.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      tableSessionId: order.tableSessionId,
      previousState: { status: prevStatus },
      newState: { status: newStatus, billTotalVnd: updatedBill?.totalAmountVnd },
      reasonVi: cancelReason,
    });

    socketHub.emitEvent(
      'order:status_changed',
      {
        orderId: order.id,
        orderCode: order.orderCode,
        tableCode: order.tableCode,
        status: newStatus,
        bill: updatedBill,
      },
      ['staff:all', `session:${order.tableSessionId}`]
    );

    return { order, bill: updatedBill };
  });
}

/**
 * Hủy từng món lẻ (VD: món hết hàng sau khi đã đặt hoặc quản lý hủy món sau khi xuất bill)
 */
export async function cancelSingleOrderItem({
  orderItemId,
  cancelReason,
  markMenuItemOutOfStock = false,
  actorUser,
}) {
  return dbStore.withTransaction(async (tx) => {
    const item = tx.orderItems.find((oi) => oi.id === orderItemId);
    if (!item) throw new AppError('Không tìm thấy món trong đơn.', 404);
    if (item.status === ORDER_STATUS.CANCELLED) {
      throw new AppError('Món này đã được hủy trước đó.', 400);
    }
    if (!cancelReason || String(cancelReason).trim().length < 3) {
      throw new AppError('Vui lòng nhập lý do hủy món.', 400, 'CANCEL_REASON_REQUIRED');
    }

    const order = tx.orders.find((o) => o.id === item.orderId);
    const bill = tx.bills.find((b) => b.tableSessionId === order.tableSessionId);

    if (bill && bill.status === BILL_STATUS.PAID) {
      throw new AppError(
        'Hóa đơn đã thanh toán xong. Vui lòng sử dụng chức năng Hoàn tiền (Refund) thay vì hủy món trực tiếp.',
        409,
        'USE_REFUND_FOR_PAID_BILL'
      );
    }

    const isPostBill =
      bill && [BILL_STATUS.BILL_REQUESTED, BILL_STATUS.LOCKED_FOR_PAYMENT].includes(bill.status);

    if (isPostBill && ![ROLES.MANAGER, ROLES.OWNER, ROLES.KITCHEN_STAFF].includes(actorUser.roleCode)) {
      throw new AppError(
        'Hóa đơn đã gửi yêu cầu thanh toán. Chỉ Quản lý, Chủ quán hoặc Bếp báo hết món mới được phép hủy món lúc này.',
        403,
        'POST_BILL_CANCEL_FORBIDDEN'
      );
    }

    const nowIso = new Date().toISOString();
    const prevStatus = item.status;
    item.status = ORDER_STATUS.CANCELLED;
    item.cancelledAt = nowIso;
    item.cancelledByUserId = actorUser.id;
    item.cancelReason = String(cancelReason).trim();
    item.updatedAt = nowIso;

    // Nếu bếp báo hết món -> tự động cập nhật MenuItem sang TEMP_UNAVAILABLE (Edge Case #3)
    if (markMenuItemOutOfStock) {
      const menuItem = tx.menuItems.find((m) => m.id === item.menuItemId);
      if (menuItem && menuItem.availabilityStatus !== MENU_AVAILABILITY.TEMP_UNAVAILABLE) {
        const oldMenuStatus = menuItem.availabilityStatus;
        menuItem.availabilityStatus = MENU_AVAILABILITY.TEMP_UNAVAILABLE;
        menuItem.updatedAt = nowIso;
        tx.menuAvailabilityLogs.unshift({
          id: `mal-${crypto.randomUUID()}`,
          menuItemId: menuItem.id,
          previousStatus: oldMenuStatus,
          newStatus: MENU_AVAILABILITY.TEMP_UNAVAILABLE,
          changedByUserId: actorUser.id,
          reasonNote: `Bếp báo hết món khi đang xử lý đơn ${order.orderCode}: ${cancelReason}`,
          changedAt: nowIso,
        });
      }
    }

    // Kiểm tra nếu tất cả các món trong Order đều bị hủy
    const siblingItems = tx.orderItems.filter((oi) => oi.orderId === order.id);
    if (siblingItems.every((oi) => oi.status === ORDER_STATUS.CANCELLED)) {
      order.status = ORDER_STATUS.CANCELLED;
      order.cancelledAt = nowIso;
      order.cancelledByUserId = actorUser.id;
      order.cancelReason = item.cancelReason;
    } else {
      order.totalAmountVnd = siblingItems
        .filter((oi) => oi.status !== ORDER_STATUS.CANCELLED)
        .reduce((s, oi) => s + oi.lineTotalVnd, 0);
    }

    // Nếu hóa đơn đang khóa thanh toán, hủy hiệu lực các khai báo tiền mặt/QR cũ để cập nhật số tiền mới
    if (bill && bill.status === BILL_STATUS.LOCKED_FOR_PAYMENT) {
      invalidatePendingPaymentAttemptsInTx(tx, bill.id, 'Cập nhật lại tổng tiền do hủy món');
      bill.status = BILL_STATUS.BILL_REQUESTED;
    }

    const updatedBill = recomputeBillTotalsInTx(tx, order.tableSessionId);

    dbStore.appendAuditLog(tx, {
      actionCode: isPostBill ? 'POST_BILL_ITEM_VOIDED' : 'ORDER_ITEM_CANCELLED',
      entityType: 'ORDER_ITEM',
      entityId: item.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      tableSessionId: order.tableSessionId,
      previousState: { status: prevStatus, lineTotalVnd: item.lineTotalVnd },
      newState: {
        status: item.status,
        newBillTotalVnd: updatedBill?.totalAmountVnd,
        markMenuItemOutOfStock,
      },
      reasonVi: item.cancelReason,
    });

    socketHub.emitEvent(
      'order:item_cancelled',
      {
        orderItemId: item.id,
        itemNameVi: item.itemNameViSnapshot,
        tableCode: order.tableCode,
        reasonVi: item.cancelReason,
        bill: updatedBill,
      },
      ['staff:all', `session:${order.tableSessionId}`]
    );

    return { cancelledItem: item, bill: updatedBill };
  });
}

function invalidatePendingPaymentAttemptsInTx(tx, billId, reason) {
  for (const decl of tx.cashDeclarations.filter((d) => d.billId === billId)) {
    if ([CASH_DECLARATION_STATUS.DECLARED, CASH_DECLARATION_STATUS.HANDOVER_CLAIMED].includes(decl.status)) {
      decl.status = CASH_DECLARATION_STATUS.SUPERSEDED;
    }
  }
  for (const bt of tx.bankTransfers.filter((t) => t.billId === billId)) {
    if (
      [
        BANK_TRANSFER_STATUS.PENDING_VERIFICATION,
        BANK_TRANSFER_STATUS.CUSTOMER_CLAIMED_TRANSFERRED,
      ].includes(bt.status)
    ) {
      bt.status = BANK_TRANSFER_STATUS.SUPERSEDED;
      bt.verificationNote = reason;
    }
  }
}

/**
 * Mở khóa hóa đơn đang trong quá trình thanh toán để khách gọi thêm món (Edge Case #4)
 */
export async function unlockBillForAddOnOrder({ tableSessionId, customerAccessToken = null, actorUser = null }) {
  return dbStore.withTransaction(async (tx) => {
    const session = tx.tableSessions.find((s) => s.id === tableSessionId);
    if (!session) throw new AppError('Không tìm thấy phiên bàn.', 404);

    if (!actorUser && session.customerAccessToken !== customerAccessToken) {
      throw new AppError('Không có quyền mở khóa phiên bàn này.', 403);
    }

    const bill = tx.bills.find((b) => b.tableSessionId === session.id);
    if (!bill) throw new AppError('Không tìm thấy hóa đơn.', 404);
    if (bill.status === BILL_STATUS.PAID) {
      throw new AppError('Hóa đơn đã thanh toán hoàn tất, không thể mở khóa.', 409);
    }

    invalidatePendingPaymentAttemptsInTx(tx, bill.id, 'Khách mở khóa hóa đơn để gọi thêm món');
    bill.status = BILL_STATUS.OPEN_DRAFT;
    bill.lockedAt = null;
    bill.version += 1;
    session.status = SESSION_STATUS.ACTIVE;

    const table = tx.tables.find((t) => t.id === session.tableId);
    if (table) table.status = TABLE_STATUS.OCCUPIED;

    dbStore.appendAuditLog(tx, {
      actionCode: 'BILL_UNLOCKED_FOR_ADDON_ORDER',
      entityType: 'BILL',
      entityId: bill.id,
      actorUserId: actorUser?.id || null,
      actorRole: actorUser?.roleCode || ROLES.CUSTOMER,
      tableSessionId: session.id,
      reasonVi: 'Mở khóa hóa đơn để đặt thêm món, hủy mã thanh toán tạm thời cũ',
    });

    socketHub.emitEvent(
      'bill:unlocked',
      { billId: bill.id, tableCode: bill.tableCode },
      ['staff:all', `session:${session.id}`]
    );

    return { session, bill };
  });
}

// ============================================================================
// 6. THREE-STEP CASH PAYMENT SYSTEM (CORE DIFFERENTIATOR)
// ============================================================================

/**
 * BƯỚC 1: KHÁCH HÀNG KHAI BÁO SỐ TIỀN MẶT ĐƯA (CUSTOMER CASH DECLARATION)
 * - Tính tiền thừa dự kiến
 * - Khóa hóa đơn chống thêm món ngầm
 * - TUYỆT ĐỐI KHÔNG ĐÁNH DẤU HÓA ĐƠN ĐÃ THANH TOÁN
 */
export async function createCustomerCashDeclaration({
  tableSessionId,
  customerAccessToken,
  declaredCashAmountVnd,
  customerHandoverConfirmed = true,
  idempotencyKey,
}) {
  const idemKey = idempotencyKey || `decl-${tableSessionId}-${declaredCashAmountVnd}`;
  const cached = dbStore.findIdempotency(idemKey, 'cash_declaration');
  if (cached) {
    return { ...JSON.parse(cached.responseJson), idempotentReplay: true };
  }

  return dbStore.withTransaction(async (tx) => {
    const session = tx.tableSessions.find((s) => s.id === tableSessionId);
    if (!session) throw new AppError('Không tìm thấy phiên bàn.', 404);
    if (session.customerAccessToken !== customerAccessToken) {
      throw new AppError('Mã phiên khách hàng không hợp lệ.', 403);
    }
    if ([SESSION_STATUS.CLOSED, SESSION_STATUS.PAID].includes(session.status)) {
      throw new AppError('Phiên bàn này đã hoàn tất thanh toán.', 409);
    }

    const bill = recomputeBillTotalsInTx(tx, session.id);
    if (!bill || bill.balanceDueVnd <= 0) {
      throw new AppError('Hóa đơn chưa có món ăn hoặc không có số dư cần thanh toán.', 400);
    }
    if (bill.status === BILL_STATUS.PAID) {
      throw new AppError('Hóa đơn đã được thanh toán.', 409);
    }

    const calc = calculateCustomerCashDeclaration(
      bill.balanceDueVnd,
      Math.trunc(Number(declaredCashAmountVnd))
    );

    // Hủy các khai báo cũ chưa xác nhận (nếu khách sửa lại số tiền trước khi nhân viên thu)
    // nhưng vẫn giữ nguyên các bản ghi cũ trong cơ sở dữ liệu với trạng thái SUPERSEDED
    invalidatePendingPaymentAttemptsInTx(tx, bill.id, 'Khách tạo khai báo tiền mặt mới');

    const nowIso = new Date().toISOString();
    const declaration = {
      id: `cdecl-${crypto.randomUUID()}`,
      declarationCode: generateCode('KBTM-'),
      billId: bill.id,
      tableSessionId: session.id,
      tableCode: session.tableCode,
      billAmountSnapshotVnd: calc.billAmountDueVnd,
      declaredCashTenderedVnd: calc.declaredCashVnd,
      expectedChangeVnd: calc.expectedChangeVnd,
      customerHandoverConfirmed: Boolean(customerHandoverConfirmed),
      handoverClaimedAt: customerHandoverConfirmed ? nowIso : null,
      status: customerHandoverConfirmed
        ? CASH_DECLARATION_STATUS.HANDOVER_CLAIMED
        : CASH_DECLARATION_STATUS.DECLARED,
      idempotencyKey: idemKey,
      declaredAt: nowIso,
    };

    tx.cashDeclarations.unshift(declaration);

    // Khóa hóa đơn để số tiền thanh toán không bị thay đổi ngầm, nhưng HÓA ĐƠN VẪN CHƯA PAID!
    bill.status = BILL_STATUS.LOCKED_FOR_PAYMENT;
    bill.lockedAt = nowIso;
    session.status = SESSION_STATUS.PAYMENT_IN_PROGRESS;

    const table = tx.tables.find((t) => t.id === session.tableId);
    if (table) table.status = TABLE_STATUS.PAYMENT_PROCESSING;

    dbStore.appendAuditLog(tx, {
      actionCode: 'CUSTOMER_CASH_DECLARED',
      entityType: 'CUSTOMER_CASH_DECLARATION',
      entityId: declaration.id,
      actorRole: ROLES.CUSTOMER,
      tableSessionId: session.id,
      newState: {
        billCode: bill.billCode,
        billAmountDueVnd: calc.billAmountDueVnd,
        declaredCashTenderedVnd: calc.declaredCashVnd,
        expectedChangeVnd: calc.expectedChangeVnd,
        billStatus: bill.status, // Vẫn là LOCKED_FOR_PAYMENT, KHÔNG PHẢI PAID
      },
    });

    const responsePayload = {
      declaration,
      bill,
      messageVi: `Đã ghi nhận khai báo tiền mặt: Khách đưa ${formatVnd(
        declaration.declaredCashTenderedVnd
      )}, Tiền thừa dự kiến ${formatVnd(
        declaration.expectedChangeVnd
      )}. Đang chờ nhân viên nhận tiền và xác nhận.`,
    };

    dbStore.saveIdempotency(tx, idemKey, 'cash_declaration', 201, responsePayload);

    socketHub.emitEvent(
      'payment:cash_declared',
      {
        declaration,
        billCode: bill.billCode,
        tableCode: session.tableCode,
      },
      ['staff:all', `session:${session.id}`]
    );

    return responsePayload;
  });
}

/**
 * BƯỚC 2: NHÂN VIÊN XÁC NHẬN ĐÃ THU TIỀN MẶT VẬT LÝ (STAFF CASH COLLECTION CONFIRMATION)
 * - Bắt buộc ca làm việc đang mở (OPEN)
 * - Đối chiếu với khai báo gốc của khách (CustomerCashDeclaration)
 * - Nếu thực nhận != khách khai báo: Gắn cờ chênh lệch (hasDeclarationDiscrepancy = true), bắt buộc nhập lý do & giải trình,
 *   GIỮ NGUYÊN bản khai báo gốc của khách (không bao giờ ghi đè!)
 * - Tiền mặt thực thu vào doanh thu & két = bill.balanceDueVnd (VD: 350.000 ₫), tuyệt đối không cộng 500.000 ₫ vào doanh thu!
 */
export async function confirmStaffCashCollection({
  billId,
  declarationId = null,
  actualCashReceivedVnd,
  actualChangeReturnedVnd,
  discrepancyReasonCode = null,
  discrepancyExplanation = null,
  idempotencyKey,
  actorUser,
}) {
  const idemKey = idempotencyKey || `staff-cash-conf-${billId}`;
  const cached = dbStore.findIdempotency(idemKey, 'staff_cash_confirmation');
  if (cached) {
    return { ...JSON.parse(cached.responseJson), idempotentReplay: true };
  }

  return dbStore.withTransaction(async (tx) => {
    const cachedInside = dbStore.findIdempotency(idemKey, 'staff_cash_confirmation');
    if (cachedInside) {
      return { ...JSON.parse(cachedInside.responseJson), idempotentReplay: true };
    }

    const activeShift = getActiveOpenShiftInTx(tx);
    if (!activeShift) {
      throw new AppError(
        'Hiện chưa có Ca làm việc nào đang mở. Vui lòng mở ca và nhập số dư đầu ca trước khi xác nhận thu tiền mặt!',
        409,
        'NO_OPEN_SHIFT'
      );
    }

    const bill = tx.bills.find((b) => b.id === billId);
    if (!bill) throw new AppError('Không tìm thấy hóa đơn cần thu tiền.', 404);
    if (bill.status === BILL_STATUS.PAID || bill.balanceDueVnd <= 0) {
      throw new AppError(
        `Hóa đơn ${bill.billCode} đã được xác nhận thanh toán đủ trước đó. Chặn thu tiền trùng lặp!`,
        409,
        'BILL_ALREADY_PAID'
      );
    }

    // Tìm bản khai báo tiền mặt mới nhất của khách cho hóa đơn này
    const declaration = declarationId
      ? tx.cashDeclarations.find((d) => d.id === declarationId && d.billId === bill.id)
      : tx.cashDeclarations.find(
          (d) =>
            d.billId === bill.id &&
            [CASH_DECLARATION_STATUS.DECLARED, CASH_DECLARATION_STATUS.HANDOVER_CLAIMED].includes(
              d.status
            )
        );

    const amountDue = bill.balanceDueVnd;
    let calc;
    try {
      calc = calculateStaffCashConfirmation({
        billAmountDueVnd: amountDue,
        customerDeclaredCashVnd: declaration ? declaration.declaredCashTenderedVnd : null,
        actualCashReceivedVnd: Math.trunc(Number(actualCashReceivedVnd)),
        actualChangeReturnedVnd: Math.trunc(Number(actualChangeReturnedVnd)),
      });
    } catch (calcErr) {
      throw new AppError(calcErr.message, 400, 'INVALID_CASH_COLLECTION_MATH');
    }

    // Nếu có chênh lệch giữa Khai báo của khách (VD: 500.000 ₫) và Nhân viên xác nhận (VD: 350.000 ₫),
    // BẮT BUỘC phải có lý do giải trình rõ ràng!
    if (calc.hasDeclarationDiscrepancy) {
      if (!discrepancyReasonCode || !discrepancyExplanation || String(discrepancyExplanation).trim().length < 5) {
        throw new AppError(
          `PHÁT HIỆN CHÊNH LỆCH KHAI BÁO: Khách khai báo đưa ${formatVnd(
            calc.customerDeclaredCashVnd
          )} nhưng nhân viên xác nhận thực nhận ${formatVnd(
            calc.actualCashReceivedVnd
          )} (Chênh lệch ${formatVnd(
            calc.declarationDiscrepancyAmountVnd
          )}). Bắt buộc chọn mã lý do và nhập ghi chú giải trình!`,
          422,
          'DECLARATION_DISCREPANCY_EXPLANATION_REQUIRED',
          {
            customerDeclaredCashVnd: calc.customerDeclaredCashVnd,
            actualCashReceivedVnd: calc.actualCashReceivedVnd,
            discrepancyAmountVnd: calc.declarationDiscrepancyAmountVnd,
          }
        );
      }
    }

    const nowIso = new Date().toISOString();

    // Cập nhật trạng thái tờ khai báo của khách nhưng TUYỆT ĐỐI GIỮ NGUYÊN declaredCashTenderedVnd gốc!
    if (declaration) {
      declaration.status = calc.hasDeclarationDiscrepancy
        ? CASH_DECLARATION_STATUS.CONFIRMED_WITH_MISMATCH
        : CASH_DECLARATION_STATUS.CONFIRMED;
    }

    const confirmation = {
      id: `sconf-${crypto.randomUUID()}`,
      confirmationCode: generateCode('XNTM-'),
      billId: bill.id,
      declarationId: declaration ? declaration.id : null,
      shiftId: activeShift.id,
      confirmedByUserId: actorUser.id,
      billAmountDueVnd: calc.billAmountDueVnd,
      customerDeclaredCashVnd: calc.customerDeclaredCashVnd,
      actualCashReceivedVnd: calc.actualCashReceivedVnd,
      actualChangeReturnedVnd: calc.actualChangeReturnedVnd,
      netCashCollectedVnd: calc.netCashCollectedVnd, // Đúng 350.000 ₫, không phải 500.000 ₫
      hasDeclarationDiscrepancy: calc.hasDeclarationDiscrepancy,
      declarationDiscrepancyAmountVnd: calc.declarationDiscrepancyAmountVnd,
      discrepancyReasonCode: calc.hasDeclarationDiscrepancy ? discrepancyReasonCode : null,
      discrepancyExplanation: calc.hasDeclarationDiscrepancy
        ? String(discrepancyExplanation).trim()
        : null,
      idempotencyKey: idemKey,
      confirmedAt: nowIso,
    };
    tx.cashConfirmations.unshift(confirmation);

    // Tạo bản ghi PaymentTransaction chính thức
    const payment = {
      id: `pay-${crypto.randomUUID()}`,
      paymentCode: generateCode('TT-'),
      billId: bill.id,
      shiftId: activeShift.id,
      paymentMethod: PAYMENT_METHOD.CASH,
      grossAmountVnd: calc.actualCashReceivedVnd,
      changeReturnedVnd: calc.actualChangeReturnedVnd,
      netCollectedVnd: calc.netCashCollectedVnd,
      cashConfirmationId: confirmation.id,
      bankTransferId: null,
      recordedByUserId: actorUser.id,
      status: 'COMPLETED',
      isTestRecord: bill.isTestRecord,
      createdAt: nowIso,
    };
    tx.payments.unshift(payment);

    // Cập nhật biến động Két tiền mặt của Ca hiện tại (+netCashCollectedVnd)
    const cashMovement = {
      id: `mov-${crypto.randomUUID()}`,
      movementCode: generateCode('KT-'),
      shiftId: activeShift.id,
      movementType: CASH_MOVEMENT_TYPE.CASH_SALE_COLLECTION,
      amountSignedVnd: calc.netCashCollectedVnd,
      amountAbsVnd: calc.netCashCollectedVnd,
      referenceBillId: bill.id,
      performedByUserId: actorUser.id,
      approvedByUserId: actorUser.id,
      reasonVi: `Thu tiền mặt hóa đơn ${bill.billCode} (Bàn ${bill.tableCode}): Nhận ${formatVnd(
        calc.actualCashReceivedVnd
      )}, Thối ${formatVnd(calc.actualChangeReturnedVnd)}, Thực thu ${formatVnd(calc.netCashCollectedVnd)}`,
      createdAt: nowIso,
    };
    tx.cashMovements.unshift(cashMovement);

    activeShift.confirmedNetCashCollectionsVnd += calc.netCashCollectedVnd;
    recomputeShiftExpectedCashInTx(tx, activeShift);

    // Ghi 2 bút toán Sổ cái tài chính (Doanh thu bán hàng & Tiền mặt tại két)
    dbStore.appendLedgerEntry(tx, {
      shiftId: activeShift.id,
      billId: bill.id,
      paymentId: payment.id,
      entryType: 'CASH_SALE_REVENUE',
      accountBucket: 'SALES_REVENUE',
      amountSignedVnd: calc.netCashCollectedVnd,
      descriptionVi: `Doanh thu hóa đơn ${bill.billCode} (Bàn ${bill.tableCode})`,
      actorUserId: actorUser.id,
      isTestRecord: bill.isTestRecord,
    });

    dbStore.appendLedgerEntry(tx, {
      shiftId: activeShift.id,
      billId: bill.id,
      paymentId: payment.id,
      entryType: 'CASH_DRAWER_COLLECTION',
      accountBucket: 'CASH_DRAWER',
      amountSignedVnd: calc.netCashCollectedVnd,
      descriptionVi: `Thực thu tiền mặt vào két hóa đơn ${bill.billCode} (Khách đưa ${formatVnd(
        calc.actualCashReceivedVnd
      )}, Thối ${formatVnd(calc.actualChangeReturnedVnd)})`,
      actorUserId: actorUser.id,
      isTestRecord: bill.isTestRecord,
    });

    // Cập nhật trạng thái Hóa đơn -> PAID và đóng Phiên bàn -> CLOSED để đón lượt khách mới
    bill.paidAmountVnd += calc.netCashCollectedVnd;
    bill.balanceDueVnd = Math.max(0, bill.totalAmountVnd - bill.paidAmountVnd);
    bill.status = bill.balanceDueVnd === 0 ? BILL_STATUS.PAID : BILL_STATUS.PARTIALLY_PAID;
    bill.settledInShiftId = activeShift.id;
    bill.paidAt = nowIso;
    bill.version += 1;
    bill.updatedAt = nowIso;

    const session = tx.tableSessions.find((s) => s.id === bill.tableSessionId);
    if (session && bill.status === BILL_STATUS.PAID) {
      session.status = SESSION_STATUS.CLOSED;
      session.closedInShiftId = activeShift.id;
      session.closedAt = nowIso;

      const table = tx.tables.find((t) => t.id === session.tableId);
      if (table && table.activeSessionId === session.id) {
        table.activeSessionId = null;
        table.status = TABLE_STATUS.IDLE;
        table.updatedAt = nowIso;
      }
    }

    dbStore.appendAuditLog(tx, {
      actionCode: calc.hasDeclarationDiscrepancy
        ? 'STAFF_CASH_CONFIRMED_WITH_DISCREPANCY'
        : 'STAFF_CASH_CONFIRMED_MATCHED',
      entityType: 'STAFF_CASH_CONFIRMATION',
      entityId: confirmation.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      shiftId: activeShift.id,
      tableSessionId: bill.tableSessionId,
      previousState: declaration
        ? { customerDeclaredCashVnd: declaration.declaredCashTenderedVnd }
        : null,
      newState: {
        actualCashReceivedVnd: confirmation.actualCashReceivedVnd,
        actualChangeReturnedVnd: confirmation.actualChangeReturnedVnd,
        netCashCollectedVnd: confirmation.netCashCollectedVnd,
        hasDeclarationDiscrepancy: confirmation.hasDeclarationDiscrepancy,
        discrepancyReasonCode: confirmation.discrepancyReasonCode,
      },
      reasonVi: confirmation.discrepancyExplanation || 'Xác nhận thu tiền mặt khớp khai báo',
    });

    const responsePayload = {
      confirmation,
      payment,
      bill,
      originalDeclaration: declaration || null,
      shiftExpectedCashVnd: activeShift.expectedClosingCashVnd,
    };

    dbStore.saveIdempotency(tx, idemKey, 'staff_cash_confirmation', 200, responsePayload);

    socketHub.emitEvent(
      'payment:cash_confirmed',
      {
        billCode: bill.billCode,
        tableCode: bill.tableCode,
        confirmation,
        billStatus: bill.status,
      },
      ['staff:all', `session:${bill.tableSessionId}`]
    );

    return responsePayload;
  });
}

/**
 * Nhân viên từ chối khai báo tiền mặt sai sự thật (Edge Case #8: Khách bấm đã đưa tiền nhưng thực tế chưa đưa)
 */
export async function rejectCustomerCashDeclaration({ declarationId, reasonVi, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const decl = tx.cashDeclarations.find((d) => d.id === declarationId);
    if (!decl) throw new AppError('Không tìm thấy khai báo tiền mặt.', 404);
    if (
      [CASH_DECLARATION_STATUS.CONFIRMED, CASH_DECLARATION_STATUS.CONFIRMED_WITH_MISMATCH].includes(
        decl.status
      )
    ) {
      throw new AppError('Khai báo này đã được xác nhận thu tiền, không thể từ chối.', 409);
    }
    if (!reasonVi || String(reasonVi).trim().length < 3) {
      throw new AppError('Vui lòng nhập lý do từ chối khai báo (VD: Chưa nhận được tiền mặt từ khách).', 400);
    }

    decl.status = CASH_DECLARATION_STATUS.REJECTED_NOT_RECEIVED;
    const bill = tx.bills.find((b) => b.id === decl.billId);
    if (bill && bill.status !== BILL_STATUS.PAID) {
      bill.status = BILL_STATUS.BILL_REQUESTED;
    }

    dbStore.appendAuditLog(tx, {
      actionCode: 'CASH_DECLARATION_REJECTED_BY_STAFF',
      entityType: 'CUSTOMER_CASH_DECLARATION',
      entityId: decl.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      tableSessionId: decl.tableSessionId,
      reasonVi: String(reasonVi).trim(),
    });

    socketHub.emitEvent(
      'payment:cash_declaration_rejected',
      {
        declarationId: decl.id,
        tableCode: decl.tableCode,
        reasonVi,
      },
      ['staff:all', `session:${decl.tableSessionId}`]
    );

    return { declaration: decl, bill };
  });
}

// ============================================================================
// 7. VIETQR BANK TRANSFER PAYMENT & VERIFICATION
// ============================================================================

/**
 * Tạo hướng dẫn thanh toán VietQR động cho hóa đơn
 * TUYỆT ĐỐI KHÔNG tự động đánh dấu hóa đơn là PAID khi tạo mã QR hoặc khi khách báo đã chuyển!
 */
export async function createVietQrPaymentAttempt({ tableSessionId, customerAccessToken = null, actorUser = null }) {
  return dbStore.withTransaction(async (tx) => {
    const session = tx.tableSessions.find((s) => s.id === tableSessionId);
    if (!session) throw new AppError('Không tìm thấy phiên bàn.', 404);

    if (!actorUser && session.customerAccessToken !== customerAccessToken) {
      throw new AppError('Không có quyền truy cập phiên bàn này.', 403);
    }

    const bill = recomputeBillTotalsInTx(tx, session.id);
    if (!bill || bill.balanceDueVnd <= 0) {
      throw new AppError('Hóa đơn không có số dư cần thanh toán.', 400);
    }
    if (bill.status === BILL_STATUS.PAID) {
      throw new AppError('Hóa đơn đã được thanh toán hoàn tất.', 409);
    }

    const bankConfig = tx.bankConfigs.find((b) => b.isActive);
    if (!bankConfig) {
      throw new AppError('Nhà hàng chưa cấu hình tài khoản ngân hàng nhận VietQR.', 500);
    }

    // Kiểm tra chữ ký toàn vẹn HMAC của cấu hình tài khoản ngân hàng
    const expectedHmac = computeBankConfigHmac(bankConfig, env.BANK_CONFIG_HMAC_SECRET);
    if (bankConfig.integrityHmac !== expectedHmac) {
      throw new AppError(
        'CẢNH BÁO BẢO MẬT: Chữ ký toàn vẹn của tài khoản ngân hàng thụ hưởng không khớp! Đã chặn tạo mã VietQR.',
        500,
        'BANK_CONFIG_INTEGRITY_FAILURE'
      );
    }

    // Nếu đã có mã VietQR đang chờ cho đúng số tiền này, trả về luôn
    const existingPending = tx.bankTransfers.find(
      (t) =>
        t.billId === bill.id &&
        t.expectedAmountVnd === bill.balanceDueVnd &&
        [
          BANK_TRANSFER_STATUS.PENDING_VERIFICATION,
          BANK_TRANSFER_STATUS.CUSTOMER_CLAIMED_TRANSFERRED,
        ].includes(t.status)
    );
    if (existingPending) {
      const qrDataUrl = await QRCode.toDataURL(existingPending.emvQrPayload, { width: 260, margin: 1 });
      return {
        bankTransfer: { ...existingPending, qrDataUrl },
        bill,
      };
    }

    invalidatePendingPaymentAttemptsInTx(tx, bill.id, 'Khởi tạo mã thanh toán VietQR mới');

    const priorAttemptCount = tx.bankTransfers.filter((t) => t.billId === bill.id).length;
    const attemptSuffix = priorAttemptCount > 0 ? ` L${priorAttemptCount + 1}` : '';
    const paymentReference = `${bill.billCode} ${session.tableCode}${attemptSuffix}`;
    const vietQr = buildVietQrPayload({
      bankBin: bankConfig.bankBin,
      accountNumber: bankConfig.accountNumber,
      accountHolderName: bankConfig.accountHolderName,
      amountVnd: bill.balanceDueVnd,
      paymentReference,
    });

    const qrDataUrl = await QRCode.toDataURL(vietQr.emvPayload, { width: 260, margin: 1 });
    const nowIso = new Date().toISOString();
    const activeShift = getActiveOpenShiftInTx(tx);

    const attempt = {
      id: `btr-${crypto.randomUUID()}`,
      transferCode: generateCode('VQR-'),
      billId: bill.id,
      tableSessionId: session.id,
      tableCode: session.tableCode,
      shiftId: activeShift ? activeShift.id : null,
      bankBin: bankConfig.bankBin,
      bankShortName: bankConfig.bankShortName,
      accountNumber: bankConfig.accountNumber,
      accountHolderName: bankConfig.accountHolderName,
      expectedAmountVnd: bill.balanceDueVnd,
      verifiedAmountVnd: 0,
      discrepancyAmountVnd: 0,
      paymentReference: vietQr.paymentReference,
      emvQrPayload: vietQr.emvPayload,
      vietQrImageUrl: vietQr.quickLinkUrl,
      status: BANK_TRANSFER_STATUS.PENDING_VERIFICATION,
      verificationMethod: null,
      externalBankTxnId: null,
      verifiedByUserId: null,
      verificationNote: null,
      overpaymentResolution: null,
      customerClaimedAt: null,
      verifiedAt: null,
      createdAt: nowIso,
    };

    tx.bankTransfers.unshift(attempt);
    bill.status = BILL_STATUS.LOCKED_FOR_PAYMENT;
    bill.lockedAt = nowIso;
    session.status = SESSION_STATUS.PAYMENT_IN_PROGRESS;

    const table = tx.tables.find((t) => t.id === session.tableId);
    if (table) table.status = TABLE_STATUS.PAYMENT_PROCESSING;

    dbStore.appendAuditLog(tx, {
      actionCode: 'VIETQR_GENERATED',
      entityType: 'BANK_TRANSFER_ATTEMPT',
      entityId: attempt.id,
      tableSessionId: session.id,
      newState: {
        billCode: bill.billCode,
        expectedAmountVnd: attempt.expectedAmountVnd,
        paymentReference: attempt.paymentReference,
        accountNumber: attempt.accountNumber,
      },
    });

    socketHub.emitEvent(
      'payment:vietqr_generated',
      {
        transferCode: attempt.transferCode,
        billCode: bill.billCode,
        tableCode: session.tableCode,
        expectedAmountVnd: attempt.expectedAmountVnd,
      },
      ['staff:all', `session:${session.id}`]
    );

    return {
      bankTransfer: { ...attempt, qrDataUrl },
      bill,
    };
  });
}

/**
 * Khách bấm "Tôi đã chuyển khoản" -> Chỉ chuyển sang trạng thái chờ xác thực ngân hàng,
 * KHÔNG BAO GIỜ tự động đánh dấu hóa đơn là PAID (Chống ảnh chụp màn hình giả mạo - Edge Case #16)
 */
export async function claimCustomerBankTransferred({ transferId, customerAccessToken }) {
  return dbStore.withTransaction(async (tx) => {
    const attempt = tx.bankTransfers.find((t) => t.id === transferId);
    if (!attempt) throw new AppError('Không tìm thấy giao dịch VietQR.', 404);

    const session = tx.tableSessions.find((s) => s.id === attempt.tableSessionId);
    if (!session || session.customerAccessToken !== customerAccessToken) {
      throw new AppError('Không có quyền thao tác trên phiên bàn này.', 403);
    }

    if (attempt.status === BANK_TRANSFER_STATUS.PENDING_VERIFICATION) {
      attempt.status = BANK_TRANSFER_STATUS.CUSTOMER_CLAIMED_TRANSFERRED;
      attempt.customerClaimedAt = new Date().toISOString();
    }

    socketHub.emitEvent(
      'payment:vietqr_customer_claimed',
      {
        transferId: attempt.id,
        billId: attempt.billId,
        tableCode: attempt.tableCode,
        expectedAmountVnd: attempt.expectedAmountVnd,
        paymentReference: attempt.paymentReference,
      },
      ['staff:all', `session:${session.id}`]
    );

    return {
      bankTransfer: attempt,
      messageVi:
        'Đã gửi thông báo cho thu ngân/quản lý kiểm tra biến động số dư ngân hàng. Lưu ý: Hóa đơn chỉ hoàn tất sau khi tài khoản ngân hàng của nhà hàng xác nhận đã nhận tiền.',
    };
  });
}

/**
 * Xác thực giao dịch chuyển khoản VietQR (Thủ công bởi Quản lý / Thu ngân được cấp quyền hoặc Webhook)
 * Xử lý đầy đủ các trường hợp: Khớp 100%, Chuyển thiếu (Underpaid), Chuyển thừa (Overpaid), Chuyển trùng (Duplicate)
 */
export async function verifyBankTransferPayment({
  transferId,
  verifiedAmountVnd,
  externalBankTxnId,
  verificationMethod = 'MANUAL_MANAGER',
  verificationNote = '',
  overpaymentResolution = 'RETURN_CASH_FROM_DRAWER', // 'RETURN_CASH_FROM_DRAWER' | 'KEEP_AS_TIP_OR_CREDIT'
  actorUser,
}) {
  return dbStore.withTransaction(async (tx) => {
    const activeShift = getActiveOpenShiftInTx(tx);
    if (!activeShift) {
      throw new AppError('Vui lòng mở ca làm việc trước khi xác nhận giao dịch thanh toán.', 409, 'NO_OPEN_SHIFT');
    }

    const attempt = tx.bankTransfers.find((t) => t.id === transferId);
    if (!attempt) throw new AppError('Không tìm thấy yêu cầu chuyển khoản VietQR.', 404);

    const cleanTxnRef = String(externalBankTxnId || '').trim();
    if (!cleanTxnRef || cleanTxnRef.length < 3) {
      throw new AppError(
        'Bắt buộc nhập Mã giao dịch ngân hàng (Bank Reference ID) từ thông báo biến động số dư thực tế của quán (Tuyệt đối không xác nhận chỉ qua ảnh chụp màn hình của khách!).',
        400,
        'BANK_TXN_REF_REQUIRED'
      );
    }

    // Kiểm tra chống trùng mã giao dịch ngân hàng (Edge Case #15: Duplicate bank transaction)
    const duplicateTxn = tx.bankTransfers.find(
      (t) => t.externalBankTxnId === cleanTxnRef && t.id !== attempt.id
    );
    if (duplicateTxn) {
      throw new AppError(
        `Mã giao dịch ngân hàng "${cleanTxnRef}" đã được sử dụng để xác nhận trước đó. Chặn xác nhận trùng lặp!`,
        409,
        'DUPLICATE_BANK_TXN_ID'
      );
    }

    const bill = tx.bills.find((b) => b.id === attempt.billId);
    if (!bill) throw new AppError('Không tìm thấy hóa đơn liên kết.', 404);

    const receivedVnd = Math.trunc(Number(verifiedAmountVnd));
    if (!Number.isSafeInteger(receivedVnd) || receivedVnd <= 0) {
      throw new AppError('Số tiền chuyển khoản xác thực phải là số nguyên dương.', 400);
    }

    const nowIso = new Date().toISOString();

    // Trường hợp hóa đơn đã PAID trước đó mà khách lại chuyển thêm 1 lần nữa (Edge Case #15)
    if (bill.status === BILL_STATUS.PAID || bill.balanceDueVnd <= 0) {
      attempt.status = BANK_TRANSFER_STATUS.DUPLICATE;
      attempt.verifiedAmountVnd = receivedVnd;
      attempt.externalBankTxnId = cleanTxnRef;
      attempt.verificationMethod = verificationMethod;
      attempt.verifiedByUserId = actorUser?.id || null;
      attempt.verificationNote =
        verificationNote || 'Giao dịch chuyển khoản trùng lặp vào hóa đơn đã thanh toán (Chờ hoàn tiền)';
      attempt.verifiedAt = nowIso;

      dbStore.appendAuditLog(tx, {
        actionCode: 'BANK_TRANSFER_DUPLICATE_DETECTED',
        entityType: 'BANK_TRANSFER_ATTEMPT',
        entityId: attempt.id,
        actorUserId: actorUser?.id || null,
        actorRole: actorUser?.roleCode || 'SYSTEM',
        shiftId: activeShift.id,
        tableSessionId: bill.tableSessionId,
        newState: {
          billCode: bill.billCode,
          duplicateAmountVnd: receivedVnd,
          externalBankTxnId: cleanTxnRef,
        },
      });

      return {
        bankTransfer: attempt,
        bill,
        exceptionState: 'DUPLICATE_TRANSFER_RECORDED',
      };
    }

    const amountDue = bill.balanceDueVnd;
    const diffVnd = receivedVnd - amountDue;

    attempt.verifiedAmountVnd = receivedVnd;
    attempt.discrepancyAmountVnd = diffVnd;
    attempt.externalBankTxnId = cleanTxnRef;
    attempt.verificationMethod = verificationMethod;
    attempt.verifiedByUserId = actorUser?.id || null;
    attempt.verificationNote = verificationNote || 'Đã đối chiếu biến động số dư tài khoản nhà hàng';
    attempt.verifiedAt = nowIso;
    attempt.shiftId = activeShift.id;

    let netAppliedToBillVnd = receivedVnd;
    let excessReturnedInCashVnd = 0;

    if (diffVnd < 0) {
      // Edge Case #13: Khách chuyển khoản thiếu (Underpayment)
      attempt.status = BANK_TRANSFER_STATUS.UNDERPAID;
      netAppliedToBillVnd = receivedVnd;
    } else if (diffVnd > 0) {
      // Edge Case #14: Khách chuyển khoản thừa (Overpayment)
      attempt.status = BANK_TRANSFER_STATUS.OVERPAID;
      attempt.overpaymentResolution = overpaymentResolution;
      netAppliedToBillVnd = amountDue;

      if (overpaymentResolution === 'RETURN_CASH_FROM_DRAWER') {
        excessReturnedInCashVnd = diffVnd;
        // Ghi phiếu chi tiền mặt từ két để trả tiền thừa cho khách chuyển khoản dư -> Két tiền cuối ca không bị lệch!
        tx.cashMovements.unshift({
          id: `mov-${crypto.randomUUID()}`,
          movementCode: generateCode('KT-'),
          shiftId: activeShift.id,
          movementType: CASH_MOVEMENT_TYPE.OVERPAYMENT_CASH_CHANGE_OUT,
          amountSignedVnd: -excessReturnedInCashVnd,
          amountAbsVnd: excessReturnedInCashVnd,
          referenceBillId: bill.id,
          performedByUserId: actorUser?.id || activeShift.responsibleCashierId,
          approvedByUserId: actorUser?.id || activeShift.responsibleCashierId,
          reasonVi: `Trả tiền mặt từ két cho khách chuyển khoản dư hóa đơn ${bill.billCode} (Chuyển ${formatVnd(
            receivedVnd
          )} / Bill ${formatVnd(amountDue)})`,
          createdAt: nowIso,
        });
        activeShift.cashTransfersOutVnd += excessReturnedInCashVnd;
        recomputeShiftExpectedCashInTx(tx, activeShift);
      }
    } else {
      attempt.status = BANK_TRANSFER_STATUS.VERIFIED;
    }

    const payment = {
      id: `pay-${crypto.randomUUID()}`,
      paymentCode: generateCode('TT-'),
      billId: bill.id,
      shiftId: activeShift.id,
      paymentMethod: PAYMENT_METHOD.VIETQR,
      grossAmountVnd: receivedVnd,
      changeReturnedVnd: excessReturnedInCashVnd,
      netCollectedVnd: netAppliedToBillVnd,
      cashConfirmationId: null,
      bankTransferId: attempt.id,
      recordedByUserId: actorUser?.id || null,
      status: 'COMPLETED',
      isTestRecord: bill.isTestRecord,
      createdAt: nowIso,
    };
    tx.payments.unshift(payment);

    dbStore.appendLedgerEntry(tx, {
      shiftId: activeShift.id,
      billId: bill.id,
      paymentId: payment.id,
      entryType: 'BANK_TRANSFER_REVENUE',
      accountBucket: 'SALES_REVENUE',
      amountSignedVnd: netAppliedToBillVnd,
      descriptionVi: `Doanh thu thanh toán VietQR hóa đơn ${bill.billCode} (Mã GD: ${cleanTxnRef})`,
      actorUserId: actorUser?.id || null,
      isTestRecord: bill.isTestRecord,
    });

    dbStore.appendLedgerEntry(tx, {
      shiftId: activeShift.id,
      billId: bill.id,
      paymentId: payment.id,
      entryType: 'VERIFIED_BANK_RECEIPT',
      accountBucket: 'BANK_ACCOUNT',
      amountSignedVnd: receivedVnd,
      descriptionVi: `Tiền chuyển khoản VietQR thực nhận vào tài khoản ngân hàng (Mã GD: ${cleanTxnRef})`,
      actorUserId: actorUser?.id || null,
      isTestRecord: bill.isTestRecord,
    });

    bill.paidAmountVnd += netAppliedToBillVnd;
    bill.balanceDueVnd = Math.max(0, bill.totalAmountVnd - bill.paidAmountVnd);
    bill.status = bill.balanceDueVnd === 0 ? BILL_STATUS.PAID : BILL_STATUS.PARTIALLY_PAID;
    if (bill.status === BILL_STATUS.PAID) {
      bill.settledInShiftId = activeShift.id;
      bill.paidAt = nowIso;
    }
    bill.version += 1;
    bill.updatedAt = nowIso;

    const session = tx.tableSessions.find((s) => s.id === bill.tableSessionId);
    if (session && bill.status === BILL_STATUS.PAID) {
      session.status = SESSION_STATUS.CLOSED;
      session.closedInShiftId = activeShift.id;
      session.closedAt = nowIso;

      const table = tx.tables.find((t) => t.id === session.tableId);
      if (table && table.activeSessionId === session.id) {
        table.activeSessionId = null;
        table.status = TABLE_STATUS.IDLE;
        table.updatedAt = nowIso;
      }
    }

    dbStore.appendAuditLog(tx, {
      actionCode: `BANK_TRANSFER_${attempt.status}`,
      entityType: 'BANK_TRANSFER_ATTEMPT',
      entityId: attempt.id,
      actorUserId: actorUser?.id || null,
      actorRole: actorUser?.roleCode || 'SYSTEM',
      shiftId: activeShift.id,
      tableSessionId: bill.tableSessionId,
      newState: {
        billCode: bill.billCode,
        expectedAmountVnd: amountDue,
        verifiedAmountVnd: receivedVnd,
        discrepancyAmountVnd: diffVnd,
        externalBankTxnId: cleanTxnRef,
        billStatus: bill.status,
      },
      reasonVi: attempt.verificationNote,
    });

    socketHub.emitEvent(
      'payment:vietqr_verified',
      {
        billCode: bill.billCode,
        tableCode: bill.tableCode,
        transferStatus: attempt.status,
        billStatus: bill.status,
        balanceDueVnd: bill.balanceDueVnd,
      },
      ['staff:all', `session:${bill.tableSessionId}`]
    );

    return {
      bankTransfer: attempt,
      payment,
      bill,
    };
  });
}

// ============================================================================
// 8. POST-PAYMENT REFUNDS & DISCOUNTS (AUDITED APPEND-ONLY ADJUSTMENTS)
// ============================================================================

export async function applyBillDiscount({ billId, discountVnd, discountReason, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const bill = tx.bills.find((b) => b.id === billId);
    if (!bill) throw new AppError('Không tìm thấy hóa đơn.', 404);
    if (bill.status === BILL_STATUS.PAID) {
      throw new AppError('Hóa đơn đã thanh toán xong, không thể áp dụng giảm giá trực tiếp.', 409);
    }

    const cleanDiscount = Math.trunc(Number(discountVnd));
    assertNonNegativeVnd(cleanDiscount, 'Số tiền giảm giá');
    if (cleanDiscount > bill.subtotalVnd) {
      throw new AppError('Số tiền giảm giá không được vượt quá tổng tiền món ăn.', 400);
    }
    if (cleanDiscount > 0 && (!discountReason || String(discountReason).trim().length < 3)) {
      throw new AppError('Vui lòng nhập lý do giảm giá hóa đơn.', 400);
    }

    const prevDiscount = bill.discountVnd;
    bill.discountVnd = cleanDiscount;
    bill.discountReason = cleanDiscount > 0 ? String(discountReason).trim() : null;

    if (bill.status === BILL_STATUS.LOCKED_FOR_PAYMENT) {
      invalidatePendingPaymentAttemptsInTx(tx, bill.id, 'Cập nhật giảm giá hóa đơn');
      bill.status = BILL_STATUS.BILL_REQUESTED;
    }

    const updatedBill = recomputeBillTotalsInTx(tx, bill.tableSessionId);

    dbStore.appendAuditLog(tx, {
      actionCode: 'BILL_DISCOUNT_APPLIED',
      entityType: 'BILL',
      entityId: bill.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      tableSessionId: bill.tableSessionId,
      previousState: { discountVnd: prevDiscount },
      newState: {
        discountVnd: updatedBill.discountVnd,
        totalAmountVnd: updatedBill.totalAmountVnd,
        balanceDueVnd: updatedBill.balanceDueVnd,
      },
      reasonVi: bill.discountReason,
    });

    socketHub.emitEvent(
      'bill:discount_updated',
      { bill: updatedBill, tableCode: bill.tableCode },
      ['staff:all', `session:${bill.tableSessionId}`]
    );

    return { bill: updatedBill };
  });
}

export async function rejectBankTransferAttempt({ transferId, reasonVi, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const attempt = tx.bankTransfers.find((t) => t.id === transferId);
    if (!attempt) throw new AppError('Không tìm thấy yêu cầu chuyển khoản VietQR.', 404);
    if (
      [
        BANK_TRANSFER_STATUS.VERIFIED,
        BANK_TRANSFER_STATUS.OVERPAID,
        BANK_TRANSFER_STATUS.UNDERPAID,
      ].includes(attempt.status)
    ) {
      throw new AppError('Giao dịch này đã được xác thực thành công trước đó, không thể từ chối.', 409);
    }
    if (!reasonVi || String(reasonVi).trim().length < 3) {
      throw new AppError('Vui lòng nhập lý do từ chối xác nhận chuyển khoản.', 400);
    }

    attempt.status = BANK_TRANSFER_STATUS.REJECTED;
    attempt.verifiedByUserId = actorUser.id;
    attempt.verificationNote = String(reasonVi).trim();

    const bill = tx.bills.find((b) => b.id === attempt.billId);
    if (bill && bill.status !== BILL_STATUS.PAID) {
      bill.status = BILL_STATUS.BILL_REQUESTED;
    }

    dbStore.appendAuditLog(tx, {
      actionCode: 'BANK_TRANSFER_CLAIM_REJECTED',
      entityType: 'BANK_TRANSFER_ATTEMPT',
      entityId: attempt.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      tableSessionId: attempt.tableSessionId,
      reasonVi: attempt.verificationNote,
    });

    socketHub.emitEvent(
      'payment:vietqr_rejected',
      {
        transferId: attempt.id,
        tableCode: attempt.tableCode,
        reasonVi: attempt.verificationNote,
      },
      ['staff:all', `session:${attempt.tableSessionId}`]
    );

    return { bankTransfer: attempt, bill };
  });
}

export async function issuePostPaymentRefund({
  billId,
  refundAmountVnd,
  paymentChannel = PAYMENT_METHOD.CASH, // 'CASH' | 'VIETQR'
  reasonVi,
  actorUser,
}) {
  return dbStore.withTransaction(async (tx) => {
    const activeShift = getActiveOpenShiftInTx(tx);
    if (!activeShift) {
      throw new AppError('Phải có ca làm việc đang mở để hạch toán hoàn tiền.', 409, 'NO_OPEN_SHIFT');
    }

    const bill = tx.bills.find((b) => b.id === billId);
    if (!bill) throw new AppError('Không tìm thấy hóa đơn.', 404);
    if (![BILL_STATUS.PAID, BILL_STATUS.REFUNDED_PARTIAL].includes(bill.status)) {
      throw new AppError('Chỉ có thể hoàn tiền cho hóa đơn đã thanh toán.', 409);
    }

    const cleanRefund = Math.trunc(Number(refundAmountVnd));
    const maxRefundable = bill.paidAmountVnd - (bill.refundedAmountVnd || 0);
    if (!Number.isSafeInteger(cleanRefund) || cleanRefund <= 0 || cleanRefund > maxRefundable) {
      throw new AppError(
        `Số tiền hoàn (${formatVnd(cleanRefund)}) không hợp lệ hoặc vượt quá số tiền có thể hoàn (${formatVnd(
          maxRefundable
        )}).`,
        400
      );
    }
    if (!reasonVi || String(reasonVi).trim().length < 5) {
      throw new AppError('Bắt buộc nhập lý do hoàn tiền chi tiết (ít nhất 5 ký tự).', 400);
    }

    const nowIso = new Date().toISOString();
    const adjustment = {
      id: `adj-${crypto.randomUUID()}`,
      adjustmentCode: generateCode('HT-'),
      billId: bill.id,
      shiftId: activeShift.id,
      adjustmentType: 'POST_PAYMENT_REFUND',
      amountVnd: cleanRefund,
      paymentChannel,
      reasonVi: String(reasonVi).trim(),
      requestedByUserId: actorUser.id,
      approvedByUserId: actorUser.id,
      createdAt: nowIso,
    };
    tx.refundsAndAdjustments.unshift(adjustment);

    if (paymentChannel === PAYMENT_METHOD.CASH) {
      tx.cashMovements.unshift({
        id: `mov-${crypto.randomUUID()}`,
        movementCode: generateCode('KT-'),
        shiftId: activeShift.id,
        movementType: CASH_MOVEMENT_TYPE.CASH_REFUND,
        amountSignedVnd: -cleanRefund,
        amountAbsVnd: cleanRefund,
        referenceBillId: bill.id,
        performedByUserId: actorUser.id,
        approvedByUserId: actorUser.id,
        reasonVi: `Chi tiền mặt tại két hoàn tiền hóa đơn ${bill.billCode}: ${reasonVi}`,
        createdAt: nowIso,
      });
      activeShift.cashRefundsVnd += cleanRefund;
      recomputeShiftExpectedCashInTx(tx, activeShift);

      dbStore.appendLedgerEntry(tx, {
        shiftId: activeShift.id,
        billId: bill.id,
        entryType: 'CASH_REFUND_OUTFLOW',
        accountBucket: 'CASH_DRAWER',
        amountSignedVnd: -cleanRefund,
        descriptionVi: `Hoàn tiền mặt hóa đơn ${bill.billCode}: ${reasonVi}`,
        actorUserId: actorUser.id,
        isTestRecord: bill.isTestRecord,
      });
    } else {
      dbStore.appendLedgerEntry(tx, {
        shiftId: activeShift.id,
        billId: bill.id,
        entryType: 'BANK_REFUND_OUTFLOW',
        accountBucket: 'BANK_ACCOUNT',
        amountSignedVnd: -cleanRefund,
        descriptionVi: `Hoàn tiền qua chuyển khoản hóa đơn ${bill.billCode}: ${reasonVi}`,
        actorUserId: actorUser.id,
        isTestRecord: bill.isTestRecord,
      });
    }

    dbStore.appendLedgerEntry(tx, {
      shiftId: activeShift.id,
      billId: bill.id,
      entryType: 'SALES_REFUND_CONTRA',
      accountBucket: 'REFUND_CONTRA',
      amountSignedVnd: -cleanRefund,
      descriptionVi: `Giảm trừ doanh thu do hoàn tiền hóa đơn ${bill.billCode}`,
      actorUserId: actorUser.id,
      isTestRecord: bill.isTestRecord,
    });

    bill.refundedAmountVnd = (bill.refundedAmountVnd || 0) + cleanRefund;
    bill.status =
      bill.refundedAmountVnd >= bill.paidAmountVnd
        ? BILL_STATUS.REFUNDED_FULL
        : BILL_STATUS.REFUNDED_PARTIAL;
    bill.updatedAt = nowIso;

    dbStore.appendAuditLog(tx, {
      actionCode: 'POST_PAYMENT_REFUND_ISSUED',
      entityType: 'BILL',
      entityId: bill.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      shiftId: activeShift.id,
      tableSessionId: bill.tableSessionId,
      newState: {
        refundAmountVnd: cleanRefund,
        paymentChannel,
        totalRefundedVnd: bill.refundedAmountVnd,
        billStatus: bill.status,
      },
      reasonVi: adjustment.reasonVi,
    });

    return { adjustment, bill, shiftExpectedCashVnd: activeShift.expectedClosingCashVnd };
  });
}

// ============================================================================
// 9. SHIFT MANAGEMENT & STEP 3 END-OF-SHIFT CASH RECONCILIATION
// ============================================================================

export function getShiftsOverview() {
  const activeShift = getActiveOpenShiftInTx(dbStore.state);
  return {
    activeShift,
    shifts: dbStore.state.shifts.map((shift) => ({
      ...shift,
      responsibleCashierName:
        dbStore.state.users.find((u) => u.id === shift.responsibleCashierId)?.fullName || 'N/A',
      reconciliations: dbStore.state.reconciliations.filter((r) => r.shiftId === shift.id),
      cashMovements: dbStore.state.cashMovements.filter((m) => m.shiftId === shift.id),
      flaggedConfirmations: dbStore.state.cashConfirmations.filter(
        (c) => c.shiftId === shift.id && c.hasDeclarationDiscrepancy
      ),
    })),
  };
}

export async function openNewShift({
  shiftNameVi,
  responsibleCashierId,
  openingCashBalanceVnd,
  cashierNote = '',
  actorUser,
}) {
  return dbStore.withTransaction(async (tx) => {
    const existingOpen = getActiveOpenShiftInTx(tx);
    if (existingOpen) {
      throw new AppError(
        `Đang có ca làm việc "${existingOpen.shiftNameVi}" (${existingOpen.shiftCode}) chưa đóng. Vui lòng kết ca cũ trước khi mở ca mới!`,
        409,
        'SHIFT_ALREADY_OPEN'
      );
    }

    const floatVnd = Math.trunc(Number(openingCashBalanceVnd));
    assertNonNegativeVnd(floatVnd, 'Số dư tiền mặt đầu ca');

    const cashier = tx.users.find((u) => u.id === (responsibleCashierId || actorUser.id));
    if (!cashier) throw new AppError('Không tìm thấy nhân viên thu ngân chịu trách nhiệm.', 404);

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.slice(0, 10);

    const newShift = {
      id: `shift-${crypto.randomUUID()}`,
      shiftCode: generateCode(`CA-${todayDate.replace(/-/g, '')}-`),
      restaurantId: tx.restaurant.id,
      shiftNameVi: String(shiftNameVi || 'Ca Làm Việc').trim(),
      operatingDate: todayDate,
      responsibleCashierId: cashier.id,
      openedByUserId: actorUser.id,
      closedByUserId: null,
      approvedByUserId: null,
      openingCashBalanceVnd: floatVnd,
      confirmedNetCashCollectionsVnd: 0,
      otherCashInflowsVnd: 0,
      cashRefundsVnd: 0,
      authorizedCashExpensesVnd: 0,
      cashTransfersOutVnd: 0,
      expectedClosingCashVnd: floatVnd,
      actualCountedCashVnd: null,
      cashDiscrepancyVnd: null,
      status: SHIFT_STATUS.OPEN,
      cashierNote: cashierNote ? String(cashierNote).trim() : null,
      managerApprovalNote: null,
      openedAt: nowIso,
      closedAt: null,
      lockedAt: null,
      isTestRecord: false,
    };

    tx.shifts.unshift(newShift);

    tx.cashMovements.unshift({
      id: `mov-${crypto.randomUUID()}`,
      movementCode: generateCode('KT-'),
      shiftId: newShift.id,
      movementType: CASH_MOVEMENT_TYPE.OPENING_FLOAT,
      amountSignedVnd: floatVnd,
      amountAbsVnd: floatVnd,
      referenceBillId: null,
      performedByUserId: cashier.id,
      approvedByUserId: actorUser.id,
      reasonVi: `Tiền mặt đầu ca (${newShift.shiftNameVi})`,
      createdAt: nowIso,
    });

    dbStore.appendAuditLog(tx, {
      actionCode: 'SHIFT_OPENED',
      entityType: 'SHIFT',
      entityId: newShift.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      shiftId: newShift.id,
      newState: {
        shiftCode: newShift.shiftCode,
        responsibleCashierId: cashier.id,
        openingCashBalanceVnd: floatVnd,
      },
    });

    socketHub.emitEvent('shift:opened', { shift: newShift });
    return newShift;
  });
}

/**
 * Ghi nhận phiếu thu/chi tiền mặt tại két trong ca (Chi phí mua đá/nguyên liệu lẻ, nạp thêm tiền lẻ, rút quỹ)
 * Bắt buộc kiểm tra ca chưa đóng (Chặn chỉnh sửa ca đã đóng - Edge Case #22 & #24)
 */
export async function recordShiftCashDrawerMovement({
  shiftId,
  movementType,
  amountVnd,
  reasonVi,
  actorUser,
}) {
  return dbStore.withTransaction(async (tx) => {
    const shift = tx.shifts.find((s) => s.id === shiftId);
    if (!shift) throw new AppError('Không tìm thấy ca làm việc.', 404);

    if ([SHIFT_STATUS.CLOSED_BALANCED, SHIFT_STATUS.CLOSED_WITH_DISCREPANCY, SHIFT_STATUS.LOCKED].includes(shift.status)) {
      dbStore.appendAuditLog(tx, {
        actionCode: 'UNAUTHORIZED_CLOSED_SHIFT_MODIFICATION_ATTEMPT',
        entityType: 'SHIFT',
        entityId: shift.id,
        actorUserId: actorUser.id,
        actorRole: actorUser.roleCode,
        shiftId: shift.id,
        reasonVi: `Cố tình thêm biến động két tiền (${movementType}) vào ca đã đóng/khóa sổ!`,
      });
      throw new AppError(
        `Ca làm việc ${shift.shiftCode} đã đóng và khóa sổ bất biến. Tuyệt đối không thể chỉnh sửa hoặc chèn thêm giao dịch vào ca đã đóng!`,
        403,
        'CLOSED_SHIFT_IMMUTABLE'
      );
    }

    const cleanAmount = Math.trunc(Number(amountVnd));
    if (!Number.isSafeInteger(cleanAmount) || cleanAmount <= 0) {
      throw new AppError('Số tiền biến động két phải là số nguyên dương.', 400);
    }
    if (!reasonVi || String(reasonVi).trim().length < 4) {
      throw new AppError('Vui lòng nhập lý do thu/chi quỹ tiền mặt rõ ràng.', 400);
    }

    let signedAmount = cleanAmount;
    if (movementType === CASH_MOVEMENT_TYPE.CASH_INFLOW_OTHER) {
      shift.otherCashInflowsVnd += cleanAmount;
      signedAmount = cleanAmount;
    } else if (movementType === CASH_MOVEMENT_TYPE.CASH_EXPENSE) {
      shift.authorizedCashExpensesVnd += cleanAmount;
      signedAmount = -cleanAmount;
    } else if (movementType === CASH_MOVEMENT_TYPE.CASH_TRANSFER_OUT) {
      shift.cashTransfersOutVnd += cleanAmount;
      signedAmount = -cleanAmount;
    } else {
      throw new AppError('Loại biến động két tiền không hợp lệ.', 400);
    }

    recomputeShiftExpectedCashInTx(tx, shift);

    const movement = {
      id: `mov-${crypto.randomUUID()}`,
      movementCode: generateCode('KT-'),
      shiftId: shift.id,
      movementType,
      amountSignedVnd: signedAmount,
      amountAbsVnd: cleanAmount,
      referenceBillId: null,
      performedByUserId: actorUser.id,
      approvedByUserId: actorUser.id,
      reasonVi: String(reasonVi).trim(),
      createdAt: new Date().toISOString(),
    };
    tx.cashMovements.unshift(movement);

    dbStore.appendAuditLog(tx, {
      actionCode: 'CASH_DRAWER_MOVEMENT_RECORDED',
      entityType: 'CASH_DRAWER_MOVEMENT',
      entityId: movement.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      shiftId: shift.id,
      newState: {
        movementType,
        amountSignedVnd: signedAmount,
        expectedClosingCashVnd: shift.expectedClosingCashVnd,
      },
      reasonVi: movement.reasonVi,
    });

    return { movement, shift };
  });
}

/**
 * BƯỚC 3: ĐỐI SOÁT KÉT TIỀN CUỐI CA & ĐÓNG CA (END-OF-SHIFT CASH RECONCILIATION)
 * Tính toán chính xác:
 *   Expected Closing Cash = Opening + Confirmed Net Cash + Other Inflows - Refunds - Expenses - Transfers Out
 *   Cash Discrepancy = Actual Counted Cash - Expected Closing Cash
 */
export async function reconcileAndCloseShift({
  shiftId,
  actualCountedCashVnd,
  denominationCounts = null,
  cashierExplanation = '',
  managerReviewNote = '',
  actorUser,
}) {
  return dbStore.withTransaction(async (tx) => {
    const shift = tx.shifts.find((s) => s.id === shiftId);
    if (!shift) throw new AppError('Không tìm thấy ca làm việc.', 404);

    if ([SHIFT_STATUS.CLOSED_BALANCED, SHIFT_STATUS.CLOSED_WITH_DISCREPANCY, SHIFT_STATUS.LOCKED].includes(shift.status)) {
      dbStore.appendAuditLog(tx, {
        actionCode: 'UNAUTHORIZED_CLOSED_SHIFT_MODIFICATION_ATTEMPT',
        entityType: 'SHIFT',
        entityId: shift.id,
        actorUserId: actorUser.id,
        actorRole: actorUser.roleCode,
        shiftId: shift.id,
        reasonVi: 'Cố tình đối soát lại ca đã khóa sổ',
      });
      throw new AppError(
        `Ca làm việc ${shift.shiftCode} đã đóng và khóa sổ. Không thể ghi đè đối soát lịch sử.`,
        403,
        'CLOSED_SHIFT_IMMUTABLE'
      );
    }

    // Kiểm tra có khai báo tiền mặt nào mà nhân viên quên xác nhận hay không (Edge Case #7)
    const unconfirmedDeclarations = tx.cashDeclarations.filter((d) =>
      [CASH_DECLARATION_STATUS.DECLARED, CASH_DECLARATION_STATUS.HANDOVER_CLAIMED].includes(d.status)
    );
    if (unconfirmedDeclarations.length > 0) {
      const tablesList = unconfirmedDeclarations.map((d) => d.tableCode).join(', ');
      throw new AppError(
        `Không thể kết ca khi còn khai báo tiền mặt chưa được nhân viên xác nhận tại bàn: ${tablesList}. Vui lòng xác nhận thu tiền hoặc từ chối khai báo trước khi đếm két!`,
        409,
        'UNCONFIRMED_CASH_DECLARATIONS_PENDING',
        { unconfirmedDeclarations }
      );
    }

    const countedVnd =
      denominationCounts && Object.keys(denominationCounts).length > 0
        ? calculateDenominationTotal(denominationCounts)
        : Math.trunc(Number(actualCountedCashVnd));

    assertNonNegativeVnd(countedVnd, 'Tiền mặt kiểm đếm thực tế');

    const reconCalc = calculateShiftReconciliation({
      openingCashBalanceVnd: shift.openingCashBalanceVnd,
      confirmedNetCashCollectionsVnd: shift.confirmedNetCashCollectionsVnd,
      otherCashInflowsVnd: shift.otherCashInflowsVnd,
      cashRefundsVnd: shift.cashRefundsVnd,
      authorizedCashExpensesVnd: shift.authorizedCashExpensesVnd,
      cashTransfersOutVnd: shift.cashTransfersOutVnd,
      actualCountedCashVnd: countedVnd,
    });

    // Nếu lệch quỹ (!== 0), bắt buộc có giải trình và nếu người bấm chỉ là CASHIER_STAFF thì chuyển sang PENDING_MANAGER_APPROVAL
    if (!reconCalc.isBalanced) {
      if (!cashierExplanation || String(cashierExplanation).trim().length < 5) {
        throw new AppError(
          `PHÁT HIỆN LỆCH KÉT TIỀN CUỐI CA: Số dư lý thuyết ${formatVnd(
            reconCalc.expectedClosingCashVnd
          )} vs Thực đếm ${formatVnd(reconCalc.actualCountedCashVnd)} (Chênh lệch: ${formatVnd(
            reconCalc.cashDiscrepancyVnd
          )}). Bắt buộc nhập giải trình nguyên nhân chênh lệch!`,
          422,
          'SHIFT_DISCREPANCY_EXPLANATION_REQUIRED',
          reconCalc
        );
      }
    }

    const attemptNumber =
      tx.reconciliations.filter((r) => r.shiftId === shift.id).length + 1;
    const nowIso = new Date().toISOString();
    const isManagerOrOwner = [ROLES.MANAGER, ROLES.OWNER].includes(actorUser.roleCode);

    const reconciliation = {
      id: `rec-${crypto.randomUUID()}`,
      reconciliationCode: generateCode('DSCA-'),
      shiftId: shift.id,
      attemptNumber,
      openingCashBalanceVnd: reconCalc.openingCashBalanceVnd,
      confirmedNetCashCollectionsVnd: reconCalc.confirmedNetCashCollectionsVnd,
      otherCashInflowsVnd: reconCalc.otherCashInflowsVnd,
      cashRefundsVnd: reconCalc.cashRefundsVnd,
      authorizedCashExpensesVnd: reconCalc.authorizedCashExpensesVnd,
      cashTransfersOutVnd: reconCalc.cashTransfersOutVnd,
      expectedClosingCashVnd: reconCalc.expectedClosingCashVnd,
      actualCountedCashVnd: reconCalc.actualCountedCashVnd,
      cashDiscrepancyVnd: reconCalc.cashDiscrepancyVnd,
      discrepancyType: reconCalc.discrepancyType,
      denominationBreakdownJson: denominationCounts ? JSON.stringify(denominationCounts) : null,
      cashierExplanation: cashierExplanation ? String(cashierExplanation).trim() : null,
      managerReviewNote: managerReviewNote ? String(managerReviewNote).trim() : null,
      countedByUserId: actorUser.id,
      approvedByUserId: reconCalc.isBalanced || isManagerOrOwner ? actorUser.id : null,
      status:
        reconCalc.isBalanced || isManagerOrOwner ? 'APPROVED_AND_LOCKED' : 'PENDING_MANAGER_APPROVAL',
      createdAt: nowIso,
    };

    tx.reconciliations.unshift(reconciliation);

    shift.expectedClosingCashVnd = reconCalc.expectedClosingCashVnd;
    shift.actualCountedCashVnd = reconCalc.actualCountedCashVnd;
    shift.cashDiscrepancyVnd = reconCalc.cashDiscrepancyVnd;
    shift.cashierNote = reconciliation.cashierExplanation || shift.cashierNote;

    if (reconCalc.isBalanced) {
      shift.status = SHIFT_STATUS.CLOSED_BALANCED;
      shift.closedByUserId = actorUser.id;
      shift.approvedByUserId = actorUser.id;
      shift.closedAt = nowIso;
      shift.lockedAt = nowIso;
    } else if (isManagerOrOwner) {
      shift.status = SHIFT_STATUS.CLOSED_WITH_DISCREPANCY;
      shift.closedByUserId = actorUser.id;
      shift.approvedByUserId = actorUser.id;
      shift.managerApprovalNote =
        reconciliation.managerReviewNote || 'Quản lý/Chủ quán đã kiểm tra và phê duyệt đóng ca có chênh lệch';
      shift.closedAt = nowIso;
      shift.lockedAt = nowIso;
    } else {
      // Thu ngân không được tự phê duyệt đóng ca khi bị thiếu/thừa quỹ!
      shift.status = SHIFT_STATUS.PENDING_MANAGER_APPROVAL;
    }

    // Tổng hợp các giao dịch nghi vấn trong ca để hiển thị ngay trong báo cáo đối soát
    const shiftFlaggedConfirmations = tx.cashConfirmations.filter(
      (c) => c.shiftId === shift.id && c.hasDeclarationDiscrepancy
    );

    dbStore.appendAuditLog(tx, {
      actionCode: reconCalc.isBalanced
        ? 'SHIFT_RECONCILED_BALANCED'
        : 'SHIFT_RECONCILED_WITH_DISCREPANCY',
      entityType: 'SHIFT_RECONCILIATION',
      entityId: reconciliation.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      shiftId: shift.id,
      newState: {
        expectedClosingCashVnd: reconCalc.expectedClosingCashVnd,
        actualCountedCashVnd: reconCalc.actualCountedCashVnd,
        cashDiscrepancyVnd: reconCalc.cashDiscrepancyVnd,
        discrepancyType: reconCalc.discrepancyType,
        shiftStatus: shift.status,
      },
      reasonVi: reconciliation.cashierExplanation,
    });

    socketHub.emitEvent('shift:reconciled', {
      shiftId: shift.id,
      shiftCode: shift.shiftCode,
      status: shift.status,
      cashDiscrepancyVnd: reconCalc.cashDiscrepancyVnd,
    });

    return {
      reconciliation,
      shift,
      flaggedTransactions: shiftFlaggedConfirmations,
    };
  });
}

/**
 * Quản lý / Chủ quán phê duyệt đóng ca đang ở trạng thái PENDING_MANAGER_APPROVAL
 */
export async function approveDiscrepantShiftClosure({ shiftId, managerApprovalNote, actorUser }) {
  return dbStore.withTransaction(async (tx) => {
    const shift = tx.shifts.find((s) => s.id === shiftId);
    if (!shift) throw new AppError('Không tìm thấy ca làm việc.', 404);
    if (shift.status !== SHIFT_STATUS.PENDING_MANAGER_APPROVAL) {
      throw new AppError('Ca làm việc này không ở trạng thái chờ phê duyệt chênh lệch.', 400);
    }
    if (!managerApprovalNote || String(managerApprovalNote).trim().length < 5) {
      throw new AppError('Quản lý bắt buộc nhập nhận xét phê duyệt biên bản chênh lệch két tiền.', 400);
    }

    const nowIso = new Date().toISOString();
    shift.status = SHIFT_STATUS.CLOSED_WITH_DISCREPANCY;
    shift.approvedByUserId = actorUser.id;
    shift.closedByUserId = shift.closedByUserId || actorUser.id;
    shift.managerApprovalNote = String(managerApprovalNote).trim();
    shift.closedAt = nowIso;
    shift.lockedAt = nowIso;

    const latestRecon = tx.reconciliations.find((r) => r.shiftId === shift.id);
    if (latestRecon) {
      latestRecon.approvedByUserId = actorUser.id;
      latestRecon.managerReviewNote = shift.managerApprovalNote;
      latestRecon.status = 'APPROVED_AND_LOCKED';
    }

    dbStore.appendAuditLog(tx, {
      actionCode: 'SHIFT_DISCREPANCY_APPROVED_BY_MANAGER',
      entityType: 'SHIFT',
      entityId: shift.id,
      actorUserId: actorUser.id,
      actorRole: actorUser.roleCode,
      shiftId: shift.id,
      newState: {
        status: shift.status,
        cashDiscrepancyVnd: shift.cashDiscrepancyVnd,
        managerApprovalNote: shift.managerApprovalNote,
      },
      reasonVi: shift.managerApprovalNote,
    });

    socketHub.emitEvent('shift:closed', { shift });
    return shift;
  });
}

// ============================================================================
// 10. FINANCIAL DASHBOARD, REPORTS & TRACEABLE AUDIT EXPLORER
// ============================================================================

export function getOwnerFinancialDashboard() {
  const state = dbStore.state;
  const activeShift = getActiveOpenShiftInTx(state);

  // 1. Doanh thu bán hàng hợp lệ (Paid + Partially Paid bills net of refunds)
  const settledBills = state.bills.filter((b) =>
    [
      BILL_STATUS.PAID,
      BILL_STATUS.PARTIALLY_PAID,
      BILL_STATUS.REFUNDED_PARTIAL,
      BILL_STATUS.REFUNDED_FULL,
    ].includes(b.status)
  );
  const grossSalesRevenueVnd = settledBills.reduce((s, b) => s + b.paidAmountVnd, 0);
  const totalRefundedVnd = settledBills.reduce((s, b) => s + (b.refundedAmountVnd || 0), 0);
  const netSalesRevenueVnd = grossSalesRevenueVnd - totalRefundedVnd;

  // 2. Thực thu tiền mặt (Net Cash Collected — KHÔNG bao gồm tiền thừa đã trả lại khách!)
  const confirmedCashPayments = state.payments.filter((p) => p.paymentMethod === PAYMENT_METHOD.CASH);
  const totalGrossCashTenderedVnd = confirmedCashPayments.reduce((s, p) => s + p.grossAmountVnd, 0);
  const totalCashChangeReturnedVnd = confirmedCashPayments.reduce((s, p) => s + p.changeReturnedVnd, 0);
  const confirmedNetCashCollectedVnd = confirmedCashPayments.reduce((s, p) => s + p.netCollectedVnd, 0);

  // 3. Tiền chuyển khoản VietQR đã xác thực
  const verifiedBankPayments = state.payments.filter((p) => p.paymentMethod === PAYMENT_METHOD.VIETQR);
  const verifiedBankReceiptsVnd = verifiedBankPayments.reduce((s, p) => s + p.netCollectedVnd, 0);

  // 4. Hóa đơn chờ thanh toán (Outstanding Bills — Tách biệt hoàn toàn khỏi Thực thu!)
  const unpaidBills = state.bills.filter(
    (b) =>
      [
        BILL_STATUS.OPEN_DRAFT,
        BILL_STATUS.BILL_REQUESTED,
        BILL_STATUS.LOCKED_FOR_PAYMENT,
        BILL_STATUS.PARTIALLY_PAID,
      ].includes(b.status) && b.balanceDueVnd > 0
  );
  const totalOutstandingBillsVnd = unpaidBills.reduce((s, b) => s + b.balanceDueVnd, 0);

  // 5. Số dư tiền mặt tại két ca hiện tại & Chênh lệch két các ca
  const currentDrawerExpectedCashVnd = activeShift ? activeShift.expectedClosingCashVnd : 0;

  let totalCashShortageVnd = 0;
  let totalCashOverageVnd = 0;
  for (const sh of state.shifts) {
    if (typeof sh.cashDiscrepancyVnd === 'number') {
      if (sh.cashDiscrepancyVnd < 0) totalCashShortageVnd += sh.cashDiscrepancyVnd;
      if (sh.cashDiscrepancyVnd > 0) totalCashOverageVnd += sh.cashDiscrepancyVnd;
    }
  }

  // 6. Doanh thu theo món ăn (Top selling items)
  const itemStatsMap = new Map();
  for (const oi of state.orderItems) {
    if (oi.status === ORDER_STATUS.CANCELLED) continue;
    const prev = itemStatsMap.get(oi.menuItemId) || {
      menuItemId: oi.menuItemId,
      nameVi: oi.itemNameViSnapshot,
      quantitySold: 0,
      revenueVnd: 0,
    };
    prev.quantitySold += oi.quantity;
    prev.revenueVnd += oi.lineTotalVnd;
    itemStatsMap.set(oi.menuItemId, prev);
  }
  const revenueByMenuItem = Array.from(itemStatsMap.values()).sort(
    (a, b) => b.revenueVnd - a.revenueVnd
  );

  // 7. Doanh thu thu tiền theo nhân viên
  const empStatsMap = new Map();
  for (const u of state.users) {
    empStatsMap.set(u.id, {
      userId: u.id,
      fullName: u.fullName,
      roleCode: u.roleCode,
      cashCollectedVnd: 0,
      bankVerifiedVnd: 0,
      declarationMismatchCount: 0,
    });
  }
  for (const conf of state.cashConfirmations) {
    const stat = empStatsMap.get(conf.confirmedByUserId);
    if (stat) {
      stat.cashCollectedVnd += conf.netCashCollectedVnd;
      if (conf.hasDeclarationDiscrepancy) stat.declarationMismatchCount += 1;
    }
  }
  for (const bt of state.bankTransfers) {
    if (bt.verifiedByUserId && empStatsMap.has(bt.verifiedByUserId)) {
      empStatsMap.get(bt.verifiedByUserId).bankVerifiedVnd += bt.verifiedAmountVnd;
    }
  }

  // 8. Các giao dịch bất thường / ngoại lệ tài chính cần Chủ quán chú ý
  const financialExceptions = [
    ...state.cashConfirmations
      .filter((c) => c.hasDeclarationDiscrepancy)
      .map((c) => ({
        id: c.id,
        type: 'CASH_DECLARATION_MISMATCH',
        titleVi: `Chênh lệch khai báo tiền mặt (${c.confirmationCode})`,
        detailVi: `Khách khai ${formatVnd(c.customerDeclaredCashVnd)} vs Thực nhận ${formatVnd(
          c.actualCashReceivedVnd
        )} — Lý do: ${c.discrepancyExplanation}`,
        amountVnd: c.declarationDiscrepancyAmountVnd,
        occurredAt: c.confirmedAt,
      })),
    ...state.reconciliations
      .filter((r) => r.cashDiscrepancyVnd !== 0)
      .map((r) => ({
        id: r.id,
        type: 'SHIFT_CASH_DISCREPANCY',
        titleVi: `Lệch két tiền cuối ca (${r.reconciliationCode})`,
        detailVi: `Lý thuyết ${formatVnd(r.expectedClosingCashVnd)} vs Thực đếm ${formatVnd(
          r.actualCountedCashVnd
        )} (${r.cashierExplanation || 'Chưa giải trình'})`,
        amountVnd: r.cashDiscrepancyVnd,
        occurredAt: r.createdAt,
      })),
    ...state.refundsAndAdjustments.map((adj) => ({
      id: adj.id,
      type: 'POST_PAYMENT_REFUND',
      titleVi: `Hoàn tiền sau thanh toán (${adj.adjustmentCode})`,
      detailVi: `${adj.reasonVi} (Kênh: ${adj.paymentChannel})`,
      amountVnd: -adj.amountVnd,
      occurredAt: adj.createdAt,
    })),
  ].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

  return {
    metrics: {
      grossSalesRevenueVnd,
      totalRefundedVnd,
      netSalesRevenueVnd,
      totalCollectedPaymentsVnd: confirmedNetCashCollectedVnd + verifiedBankReceiptsVnd,
      confirmedNetCashCollectedVnd,
      totalGrossCashTenderedVnd,
      totalCashChangeReturnedVnd,
      verifiedBankReceiptsVnd,
      totalOutstandingBillsVnd,
      currentDrawerExpectedCashVnd,
      totalCashShortageVnd,
      totalCashOverageVnd,
      activeTablesCount: state.tables.filter((t) => t.status !== TABLE_STATUS.IDLE).length,
      totalTablesCount: state.tables.length,
      openOrdersCount: state.orders.filter(
        (o) => ![ORDER_STATUS.SERVED, ORDER_STATUS.CANCELLED].includes(o.status)
      ).length,
    },
    activeShift,
    unpaidBills,
    settledBills,
    revenueByMenuItem,
    revenueByEmployee: Array.from(empStatsMap.values()),
    financialExceptions,
    recentCashConfirmations: state.cashConfirmations.slice(0, 30),
    recentCashDeclarations: state.cashDeclarations.slice(0, 30),
    recentBankTransfers: state.bankTransfers.slice(0, 30),
    recentLedgerEntries: state.ledgerEntries.slice(-40).reverse(),
  };
}
