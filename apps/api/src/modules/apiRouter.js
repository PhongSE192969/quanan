// ============================================================================
// REST API ROUTER — QR SMART RESTAURANT
// Phân tách rõ ràng giữa:
//   1. Public / Customer QR Session Endpoints (Scoping chặt theo customerAccessToken)
//   2. Staff / Kitchen / Cashier / Manager / Owner Protected Endpoints (RBAC)
// ============================================================================

import { Router } from 'express';
import { ROLES } from '@qr-restaurant/shared';
import { dbStore } from '../db/repository.js';
import { env } from '../config/env.js';
import { testSupabaseConnection } from '../config/supabase.js';
import { authenticateStaff, requireRoles, AppError } from '../middleware/auth.js';
import { computeWebhookHmac } from '../utils/crypto.js';
import {
  loginStaff,
  listEmployees,
  createEmployee,
  updateEmployeeStatus,
  getRestaurantSettings,
  updateRestaurantSettings,
  updateReceivingBankConfig,
  getCustomerMenu,
  getAdminMenu,
  createMenuCategory,
  createOrUpdateMenuItem,
  updateMenuItemAvailability,
  listTablesWithQrAndSession,
  createRestaurantTable,
  regenerateTableQrToken,
  scanTableQrOrLoadSession,
  activateTableSessionByStaff,
  submitCustomerOrder,
  listOrdersForKitchenAndStaff,
  updateOrderStatus,
  cancelSingleOrderItem,
  unlockBillForAddOnOrder,
  createCustomerCashDeclaration,
  confirmStaffCashCollection,
  rejectCustomerCashDeclaration,
  createVietQrPaymentAttempt,
  claimCustomerBankTransferred,
  verifyBankTransferPayment,
  rejectBankTransferAttempt,
  applyBillDiscount,
  issuePostPaymentRefund,
  getShiftsOverview,
  openNewShift,
  recordShiftCashDrawerMovement,
  reconcileAndCloseShift,
  approveDiscrepantShiftClosure,
  getOwnerFinancialDashboard,
} from '../services/restaurantService.js';

export const apiRouter = Router();

// Đảm bảo dữ liệu luôn được nạp trực tiếp từ Supabase PostgreSQL trước mọi request
apiRouter.use(async (_req, _res, next) => {
  try {
    await dbStore.ensureConnected();
    next();
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 0. HEALTH CHECK & SYSTEM STATUS
// ============================================================================
apiRouter.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      service: 'qr-smart-restaurant-api',
      status: 'OK',
      timestamp: new Date().toISOString(),
      osPlatform: process.platform,
      supabaseConfigured: env.IS_SUPABASE_CREDENTIALS_CONFIGURED,
      supabaseConnected: dbStore.supabaseConnected,
      supabaseStatusMessage: dbStore.supabaseConnectionError || 'Đã kết nối Supabase PostgreSQL',
      autoBankWebhookEnabled: env.AUTO_BANK_WEBHOOK_ENABLED,
    },
  });
});

// ============================================================================
// 1. AUTHENTICATION ENDPOINTS
// ============================================================================
apiRouter.post('/auth/login', (req, res, next) => {
  try {
    const result = loginStaff({
      username: req.body?.username,
      password: req.body?.password,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/auth/me', authenticateStaff, (req, res) => {
  res.json({ success: true, data: { user: req.user } });
});

// ============================================================================
// 2. CUSTOMER QR ORDERING & PAYMENT ENDPOINTS (SCOPED BY TABLE SESSION TOKEN)
// ============================================================================

// Khách xem thực đơn
apiRouter.get('/customer/menu', (_req, res) => {
  res.json({ success: true, data: getCustomerMenu() });
});

// Khách quét mã QR bàn hoặc tải lại phiên bàn đang mở
apiRouter.post('/customer/table-session/scan', async (req, res, next) => {
  try {
    const data = await scanTableQrOrLoadSession({
      tableCode: req.body?.tableCode,
      qrSecretToken: req.body?.qrSecretToken,
      existingSessionId: req.body?.existingSessionId,
      existingAccessToken: req.body?.existingAccessToken,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Khách tải trạng thái phiên bàn hiện tại (Dùng khi Socket.IO kết nối lại)
apiRouter.get('/customer/table-session/:sessionId', async (req, res, next) => {
  try {
    const token =
      req.headers['x-customer-session-token'] || req.query.token || '';
    const data = await scanTableQrOrLoadSession({
      existingSessionId: req.params.sessionId,
      existingAccessToken: String(token),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Khách đặt món (Có Idempotency Key chống bấm đúp)
apiRouter.post('/customer/orders', async (req, res, next) => {
  try {
    const idempotencyKey =
      req.headers['idempotency-key'] || req.body?.idempotencyKey;
    const data = await submitCustomerOrder({
      tableSessionId: req.body?.tableSessionId,
      customerAccessToken:
        req.headers['x-customer-session-token'] || req.body?.customerAccessToken,
      items: req.body?.items,
      noteVi: req.body?.noteVi,
      idempotencyKey,
    });
    res.status(data.idempotentReplay ? 200 : 201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Khách mở khóa hóa đơn đang thanh toán để gọi thêm món (Edge Case #4)
apiRouter.post('/customer/bill/unlock', async (req, res, next) => {
  try {
    const data = await unlockBillForAddOnOrder({
      tableSessionId: req.body?.tableSessionId,
      customerAccessToken:
        req.headers['x-customer-session-token'] || req.body?.customerAccessToken,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// BƯỚC 1: Khách khai báo số tiền mặt đưa cho nhân viên
apiRouter.post('/customer/payments/cash-declaration', async (req, res, next) => {
  try {
    const idempotencyKey =
      req.headers['idempotency-key'] || req.body?.idempotencyKey;
    const data = await createCustomerCashDeclaration({
      tableSessionId: req.body?.tableSessionId,
      customerAccessToken:
        req.headers['x-customer-session-token'] || req.body?.customerAccessToken,
      declaredCashAmountVnd: req.body?.declaredCashAmountVnd,
      customerHandoverConfirmed: req.body?.customerHandoverConfirmed ?? true,
      idempotencyKey,
    });
    res.status(data.idempotentReplay ? 200 : 201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Khách chọn thanh toán chuyển khoản VietQR
apiRouter.post('/customer/payments/vietqr', async (req, res, next) => {
  try {
    const data = await createVietQrPaymentAttempt({
      tableSessionId: req.body?.tableSessionId,
      customerAccessToken:
        req.headers['x-customer-session-token'] || req.body?.customerAccessToken,
    });
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Khách báo đã thực hiện chuyển khoản trên app ngân hàng (Chờ xác thực)
apiRouter.post('/customer/payments/vietqr/:transferId/claim', async (req, res, next) => {
  try {
    const data = await claimCustomerBankTransferred({
      transferId: req.params.transferId,
      customerAccessToken:
        req.headers['x-customer-session-token'] || req.body?.customerAccessToken,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 3. STAFF, KITCHEN, MANAGER & OWNER PROTECTED ENDPOINTS
// ============================================================================

// Danh sách bàn + QR code + Phiên đang hoạt động
apiRouter.get(
  '/tables',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF, ROLES.KITCHEN_STAFF),
  async (req, res, next) => {
    try {
      const baseUrl =
        req.query.baseUrl || `${req.protocol}://${req.get('host')}`;
      const tables = await listTablesWithQrAndSession(String(baseUrl));
      res.json({ success: true, data: { tables } });
    } catch (err) {
      next(err);
    }
  }
);

// Tạo bàn ăn mới kèm sinh mã QR bảo mật duy nhất
apiRouter.post(
  '/tables',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const table = await createRestaurantTable({
        tableCode: req.body?.tableCode,
        tableNameVi: req.body?.tableNameVi,
        areaNameVi: req.body?.areaNameVi,
        seatCapacity: req.body?.seatCapacity,
        actorUser: req.user,
      });
      res.status(201).json({ success: true, data: { table } });
    } catch (err) {
      next(err);
    }
  }
);

// Tạo mới (xoay) mã bảo mật QR của bàn ăn
apiRouter.patch(
  '/tables/:tableId/regenerate-qr',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const table = await regenerateTableQrToken({
        tableId: req.params.tableId,
        actorUser: req.user,
      });
      res.json({ success: true, data: { table } });
    } catch (err) {
      next(err);
    }
  }
);

// Nhân viên kích hoạt bàn có khách thực tế
apiRouter.post(
  '/tables/sessions/:sessionId/activate',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF),
  async (req, res, next) => {
    try {
      const session = await activateTableSessionByStaff({
        tableSessionId: req.params.sessionId,
        actorUser: req.user,
      });
      res.json({ success: true, data: { session } });
    } catch (err) {
      next(err);
    }
  }
);

// Danh sách đơn gọi món cho Bếp & Phục vụ
apiRouter.get(
  '/orders',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF, ROLES.KITCHEN_STAFF),
  (_req, res) => {
    res.json({ success: true, data: { orders: listOrdersForKitchenAndStaff() } });
  }
);

// Cập nhật trạng thái đơn gọi món (Nhận đơn -> Đang nấu -> Đã xong -> Đã phục vụ / Hủy)
apiRouter.patch(
  '/orders/:orderId/status',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF, ROLES.KITCHEN_STAFF),
  async (req, res, next) => {
    try {
      const data = await updateOrderStatus({
        orderId: req.params.orderId,
        newStatus: req.body?.status,
        cancelReason: req.body?.cancelReason,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Hủy 1 món lẻ trong đơn (Hỗ trợ Bếp báo hết món hoặc Quản lý hủy món sau khi xuất bill)
apiRouter.post(
  '/orders/items/:orderItemId/cancel',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF, ROLES.KITCHEN_STAFF),
  async (req, res, next) => {
    try {
      const data = await cancelSingleOrderItem({
        orderItemId: req.params.orderItemId,
        cancelReason: req.body?.cancelReason,
        markMenuItemOutOfStock: Boolean(req.body?.markMenuItemOutOfStock),
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Quản lý thực đơn
apiRouter.get(
  '/menu/admin',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.CASHIER_STAFF),
  (_req, res) => {
    res.json({ success: true, data: getAdminMenu() });
  }
);

apiRouter.post(
  '/menu/categories',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const category = await createMenuCategory({
        code: req.body?.code,
        nameVi: req.body?.nameVi,
        sortOrder: req.body?.sortOrder,
        actorUser: req.user,
      });
      res.status(201).json({ success: true, data: { category } });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.post(
  '/menu/items',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const item = await createOrUpdateMenuItem({
        itemId: null,
        payload: req.body,
        actorUser: req.user,
      });
      res.status(201).json({ success: true, data: { item } });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.put(
  '/menu/items/:itemId',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const item = await createOrUpdateMenuItem({
        itemId: req.params.itemId,
        payload: req.body,
        actorUser: req.user,
      });
      res.json({ success: true, data: { item } });
    } catch (err) {
      next(err);
    }
  }
);

// Cập nhật nhanh tình trạng món (Đang bán / Tạm hết hàng / Ngừng kinh doanh)
apiRouter.patch(
  '/menu/items/:itemId/availability',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.KITCHEN_STAFF),
  async (req, res, next) => {
    try {
      const data = await updateMenuItemAvailability({
        itemId: req.params.itemId,
        availabilityStatus: req.body?.availabilityStatus,
        reasonNote: req.body?.reasonNote,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 4. PAYMENT CONFIRMATION & RECONCILIATION ENDPOINTS
// ============================================================================

// BƯỚC 2: Nhân viên xác nhận thực thu tiền mặt & tiền thối
apiRouter.post(
  '/payments/cash-confirmation',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF),
  async (req, res, next) => {
    try {
      const idempotencyKey =
        req.headers['idempotency-key'] || req.body?.idempotencyKey;
      const data = await confirmStaffCashCollection({
        billId: req.body?.billId,
        declarationId: req.body?.declarationId,
        actualCashReceivedVnd: req.body?.actualCashReceivedVnd,
        actualChangeReturnedVnd: req.body?.actualChangeReturnedVnd,
        discrepancyReasonCode: req.body?.discrepancyReasonCode,
        discrepancyExplanation: req.body?.discrepancyExplanation,
        idempotencyKey,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Từ chối khai báo tiền mặt sai sự thật của khách
apiRouter.post(
  '/payments/cash-declaration/:declarationId/reject',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF),
  async (req, res, next) => {
    try {
      const data = await rejectCustomerCashDeclaration({
        declarationId: req.params.declarationId,
        reasonVi: req.body?.reasonVi,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Xác thực chuyển khoản VietQR thủ công có kiểm soát (Bởi Quản lý / Chủ quán)
apiRouter.post(
  '/payments/vietqr/:transferId/verify',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const data = await verifyBankTransferPayment({
        transferId: req.params.transferId,
        verifiedAmountVnd: req.body?.verifiedAmountVnd,
        externalBankTxnId: req.body?.externalBankTxnId,
        verificationMethod: 'MANUAL_MANAGER',
        verificationNote: req.body?.verificationNote,
        overpaymentResolution: req.body?.overpaymentResolution,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Từ chối yêu cầu xác nhận chuyển khoản VietQR khi tiền chưa vào tài khoản
apiRouter.post(
  '/payments/vietqr/:transferId/reject',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const data = await rejectBankTransferAttempt({
        transferId: req.params.transferId,
        reasonVi: req.body?.reasonVi,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Áp dụng giảm giá cho hóa đơn trước khi thanh toán (Quản lý / Chủ quán)
apiRouter.post(
  '/bills/:billId/discount',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const data = await applyBillDiscount({
        billId: req.params.billId,
        discountVnd: req.body?.discountVnd,
        discountReason: req.body?.discountReason,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Webhook xác thực chuyển khoản tự động (Tùy chọn khi cấu hình dịch vụ ngân hàng)
apiRouter.post('/webhooks/vietqr', async (req, res, next) => {
  try {
    if (!env.AUTO_BANK_WEBHOOK_ENABLED || !env.BANK_WEBHOOK_SECRET) {
      throw new AppError(
        'Tích hợp Webhook ngân hàng tự động hiện chưa được bật trong cấu hình (.env). Vui lòng xác nhận thủ công qua Quản lý.',
        501,
        'WEBHOOK_NOT_CONFIGURED'
      );
    }
    const signature = req.headers['x-webhook-signature'] || '';
    const expectedSig = computeWebhookHmac(JSON.stringify(req.body), env.BANK_WEBHOOK_SECRET);
    if (signature !== expectedSig) {
      throw new AppError('Chữ ký xác thực Webhook ngân hàng không hợp lệ.', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    const data = await verifyBankTransferPayment({
      transferId: req.body?.transferId,
      verifiedAmountVnd: req.body?.amountVnd,
      externalBankTxnId: req.body?.bankTransactionId,
      verificationMethod: 'AUTO_WEBHOOK',
      verificationNote: 'Xác thực tự động qua Webhook ngân hàng',
      actorUser: null,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Hoàn tiền sau thanh toán (Post-payment refund - Chỉ Manager / Owner)
apiRouter.post(
  '/payments/refund',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const data = await issuePostPaymentRefund({
        billId: req.body?.billId,
        refundAmountVnd: req.body?.refundAmountVnd,
        paymentChannel: req.body?.paymentChannel,
        reasonVi: req.body?.reasonVi,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 5. SHIFT MANAGEMENT & STEP 3 CASH RECONCILIATION ENDPOINTS
// ============================================================================

apiRouter.get(
  '/shifts',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF),
  (_req, res) => {
    res.json({ success: true, data: getShiftsOverview() });
  }
);

apiRouter.post(
  '/shifts/open',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF),
  async (req, res, next) => {
    try {
      const shift = await openNewShift({
        shiftNameVi: req.body?.shiftNameVi,
        responsibleCashierId: req.body?.responsibleCashierId,
        openingCashBalanceVnd: req.body?.openingCashBalanceVnd,
        cashierNote: req.body?.cashierNote,
        actorUser: req.user,
      });
      res.status(201).json({ success: true, data: { shift } });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.post(
  '/shifts/:shiftId/cash-movements',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const data = await recordShiftCashDrawerMovement({
        shiftId: req.params.shiftId,
        movementType: req.body?.movementType,
        amountVnd: req.body?.amountVnd,
        reasonVi: req.body?.reasonVi,
        actorUser: req.user,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// BƯỚC 3: Đối soát két tiền cuối ca
apiRouter.post(
  '/shifts/:shiftId/reconcile',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER, ROLES.CASHIER_STAFF),
  async (req, res, next) => {
    try {
      const data = await reconcileAndCloseShift({
        shiftId: req.params.shiftId,
        actualCountedCashVnd: req.body?.actualCountedCashVnd,
        denominationCounts: req.body?.denominationCounts,
        cashierExplanation: req.body?.cashierExplanation,
        managerReviewNote: req.body?.managerReviewNote,
        actorUser: req.user,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Quản lý / Chủ quán phê duyệt đóng ca có chênh lệch
apiRouter.post(
  '/shifts/:shiftId/approve-discrepancy',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (req, res, next) => {
    try {
      const shift = await approveDiscrepantShiftClosure({
        shiftId: req.params.shiftId,
        managerApprovalNote: req.body?.managerApprovalNote,
        actorUser: req.user,
      });
      res.json({ success: true, data: { shift } });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 6. OWNER DASHBOARD, EMPLOYEES, AUDIT LOGS & BANK SETTINGS
// ============================================================================

apiRouter.get(
  '/dashboard/financial',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  (_req, res) => {
    res.json({ success: true, data: getOwnerFinancialDashboard() });
  }
);

apiRouter.get(
  '/audit-logs',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  (_req, res) => {
    res.json({
      success: true,
      data: { auditLogs: dbStore.state.auditLogs.slice(0, 150) },
    });
  }
);

apiRouter.get(
  '/employees',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  (_req, res) => {
    res.json({ success: true, data: { employees: listEmployees() } });
  }
);

apiRouter.post(
  '/employees',
  authenticateStaff,
  requireRoles(ROLES.OWNER),
  async (req, res, next) => {
    try {
      const employee = await createEmployee({
        ...req.body,
        actorUser: req.user,
      });
      res.status(201).json({ success: true, data: { employee } });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.patch(
  '/employees/:userId',
  authenticateStaff,
  requireRoles(ROLES.OWNER),
  async (req, res, next) => {
    try {
      const employee = await updateEmployeeStatus({
        userId: req.params.userId,
        isActive: req.body?.isActive,
        roleCode: req.body?.roleCode,
        actorUser: req.user,
      });
      res.json({ success: true, data: { employee } });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.get('/settings', authenticateStaff, (_req, res) => {
  res.json({ success: true, data: getRestaurantSettings() });
});

apiRouter.put(
  '/settings/restaurant',
  authenticateStaff,
  requireRoles(ROLES.OWNER),
  async (req, res, next) => {
    try {
      const restaurant = await updateRestaurantSettings({
        payload: req.body,
        actorUser: req.user,
      });
      res.json({ success: true, data: { restaurant } });
    } catch (err) {
      next(err);
    }
  }
);

// Cập nhật tài khoản ngân hàng nhận VietQR — Kiểm tra bảo mật bên trong service để bắt và ghi log cả khi Manager cố tình gọi!
apiRouter.put(
  '/settings/bank-account',
  authenticateStaff,
  async (req, res, next) => {
    try {
      const bankConfig = await updateReceivingBankConfig({
        bankBin: req.body?.bankBin,
        accountNumber: req.body?.accountNumber,
        accountHolderName: req.body?.accountHolderName,
        ownerPassword: req.body?.ownerPassword,
        actorUser: req.user,
        ipAddress: req.ip,
      });
      res.json({ success: true, data: { bankConfig } });
    } catch (err) {
      next(err);
    }
  }
);

// Kiểm tra và cấu hình trực tiếp kết nối Supabase PostgreSQL (Owner-only)
apiRouter.get(
  '/settings/supabase',
  authenticateStaff,
  requireRoles(ROLES.OWNER, ROLES.MANAGER),
  async (_req, res, next) => {
    try {
      const status = await testSupabaseConnection();
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.post(
  '/settings/supabase',
  authenticateStaff,
  requireRoles(ROLES.OWNER),
  async (req, res, next) => {
    try {
      const result = await dbStore.configureAndConnectSupabase({
        databaseUrl: req.body?.databaseUrl,
        directUrl: req.body?.directUrl,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);
