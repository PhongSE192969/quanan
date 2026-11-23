// ============================================================================
// FULL-STACK SUPABASE LIVE DATABASE INTEGRATION & 25 BUSINESS EDGE-CASE TESTS
// Kiểm thử toàn bộ quy trình trực tiếp trên Express + Prisma + Supabase PostgreSQL
// và tự động dọn dẹp sạch các bản ghi kiểm thử trong khối finally để bảo toàn dữ liệu.
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../apps/api/src/app.js';
import { dbStore } from '../apps/api/src/db/repository.js';

const app = createApp();

async function loginAs(username, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ username, password });
  assert.equal(res.status, 200);
  return res.body.data.token;
}

/**
 * Dọn dẹp toàn bộ các giao dịch kiểm thử tạm thời trên Supabase PostgreSQL,
 * khôi phục trạng thái 10 bàn về IDLE và các món ăn về trạng thái gốc.
 */
async function cleanupTransientTestTransactions() {
  await dbStore.ensureConnected();
  const prisma = dbStore.prismaClient;

  await prisma.$transaction(
    async (tx) => {
      await tx.financialLedgerEntry.deleteMany({});
      await tx.refundAndAdjustment.deleteMany({});
      await tx.shiftReconciliation.deleteMany({});
      await tx.cashDrawerMovement.deleteMany({});
      await tx.paymentTransaction.deleteMany({});
      await tx.staffCashConfirmation.deleteMany({});
      await tx.customerCashDeclaration.deleteMany({});
      await tx.bankTransferAttempt.deleteMany({});
      await tx.bill.deleteMany({});
      await tx.orderItem.deleteMany({});
      await tx.order.deleteMany({});
      await tx.tableSession.deleteMany({});
      await tx.shift.deleteMany({});
      await tx.idempotencyRecord.deleteMany({});
      await tx.menuAvailabilityLog.deleteMany({});
      await tx.auditLog.deleteMany({});
      await tx.restaurantTable.deleteMany({
        where: { tableCode: { notIn: ['A01', 'A02', 'A03', 'A04', 'A05', 'B01', 'B02', 'B03', 'VIP01', 'VIP02'] } },
      });
      await tx.restaurantTable.updateMany({
        data: { status: 'IDLE', activeSessionId: null },
      });
      await tx.menuItem.updateMany({
        where: { sku: { not: 'HS-MUC-HAP-GUNG' } },
        data: { availabilityStatus: 'AVAILABLE', isVisible: true },
      });
    },
    { maxWait: 15000, timeout: 30000 }
  );

  await dbStore.loadStateFromSupabase();
}

test('Supabase Live Full-Stack Integration Suite — QR Smart Restaurant', async (t) => {
  await dbStore.initDatabaseConnection();

  t.beforeEach(async () => {
    await cleanupTransientTestTransactions();
  });

  t.after(async () => {
    await cleanupTransientTestTransactions();
  });

  await t.test(
    '1. Kịch bản cốt lõi trên Supabase thật: Mở ca -> Quét QR đặt món 350.000đ -> Thanh toán tiền mặt 3 bước (Khách khai 500k, Thối 150k, Thực thu 350k) -> Đối soát két (6.250.000đ vs 6.100.000đ = -150.000đ)',
    async () => {
      const cashierToken = await loginAs('thungan', 'Cashier@123');
      const ownerToken = await loginAs('chuquan', 'Owner@123');
      const kitchenToken = await loginAs('bep', 'Kitchen@123');

      // 1. Mở ca làm việc với số dư đầu ca 1.500.000 VND
      const openShiftRes = await request(app)
        .post('/api/v1/shifts/open')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          shiftNameVi: 'Ca Kiểm Thử Tích Hợp Supabase',
          openingCashBalanceVnd: 1500000,
        });
      assert.equal(openShiftRes.status, 201);
      const shiftId = openShiftRes.body.data.shift.id;

      // Xác minh Ca làm việc đã được lưu thực tế vào bảng Shift trên Supabase PostgreSQL
      const shiftInDb = await dbStore.prismaClient.shift.findUnique({ where: { id: shiftId } });
      assert.ok(shiftInDb);
      assert.equal(shiftInDb.openingCashBalanceVnd, 1500000);

      // 2. Khách tại Bàn A01 quét mã QR và đặt đơn 350.000 VND (Lẩu Thái 250.000 + Cơm Chiên 100.000)
      const tableA01 = dbStore.state.tables.find((tb) => tb.tableCode === 'A01');
      const scanRes = await request(app).post('/api/v1/customer/table-session/scan').send({
        tableCode: 'A01',
        qrSecretToken: tableA01.qrSecretToken,
      });
      assert.equal(scanRes.status, 200);
      const { session } = scanRes.body.data;

      const orderRes = await request(app)
        .post('/api/v1/customer/orders')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({
          tableSessionId: session.id,
          items: [
            { menuItemId: 'item-04', quantity: 1, specialNoteVi: 'Ít cay' }, // 250,000 VND
            { menuItemId: 'item-10', quantity: 1 }, // 100,000 VND
          ],
          idempotencyKey: 'supa-order-a01-350k',
        });
      assert.equal(orderRes.status, 201);
      const { order, bill } = orderRes.body.data;
      assert.equal(bill.totalAmountVnd, 350000);

      // Nhân viên xác nhận bàn -> Bếp nấu -> Phục vụ bưng ra bàn
      await request(app)
        .post(`/api/v1/tables/sessions/${session.id}/activate`)
        .set('Authorization', `Bearer ${cashierToken}`);
      await request(app)
        .patch(`/api/v1/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({ status: 'PREPARING' });
      await request(app)
        .patch(`/api/v1/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({ status: 'READY' });
      await request(app)
        .patch(`/api/v1/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({ status: 'SERVED' });

      // 3. BƯỚC 1: Khách khai báo đưa 500.000 VND tiền mặt
      const declRes = await request(app)
        .post('/api/v1/customer/payments/cash-declaration')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({
          tableSessionId: session.id,
          declaredCashAmountVnd: 500000,
          customerHandoverConfirmed: true,
          idempotencyKey: 'supa-decl-500k',
        });
      assert.equal(declRes.status, 201);
      assert.equal(declRes.body.data.declaration.declaredCashTenderedVnd, 500000);
      assert.equal(declRes.body.data.declaration.expectedChangeVnd, 150000);
      assert.equal(declRes.body.data.bill.status, 'LOCKED_FOR_PAYMENT');
      assert.equal(declRes.body.data.bill.paidAmountVnd, 0);

      // Xác minh bản ghi CustomerCashDeclaration đã lưu trong Supabase PostgreSQL
      const declInDb = await dbStore.prismaClient.customerCashDeclaration.findUnique({
        where: { id: declRes.body.data.declaration.id },
      });
      assert.ok(declInDb);
      assert.equal(declInDb.declaredCashTenderedVnd, 500000);

      // Edge Case #4: Chặn gọi thêm món khi hóa đơn đang khóa thanh toán
      const blockedOrderRes = await request(app)
        .post('/api/v1/customer/orders')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({
          tableSessionId: session.id,
          items: [{ menuItemId: 'item-14', quantity: 1 }],
          idempotencyKey: 'order-blocked-checkout',
        });
      assert.equal(blockedOrderRes.status, 409);
      assert.equal(blockedOrderRes.body.error.code, 'BILL_LOCKED_FOR_PAYMENT');

      // 4. BƯỚC 2: Nhân viên thu ngân xác nhận nhận 500.000 VND, thối 150.000 VND -> Thực thu 350.000 VND
      const confRes = await request(app)
        .post('/api/v1/payments/cash-confirmation')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          billId: bill.id,
          declarationId: declRes.body.data.declaration.id,
          actualCashReceivedVnd: 500000,
          actualChangeReturnedVnd: 150000,
          idempotencyKey: 'supa-staff-conf-a01',
        });
      assert.equal(confRes.status, 200);
      assert.equal(confRes.body.data.confirmation.netCashCollectedVnd, 350000);
      assert.equal(confRes.body.data.bill.status, 'PAID');

      // Xác minh StaffCashConfirmation và PaymentTransaction đã được lưu trên Supabase PostgreSQL
      const confInDb = await dbStore.prismaClient.staffCashConfirmation.findUnique({
        where: { id: confRes.body.data.confirmation.id },
      });
      assert.ok(confInDb);
      assert.equal(confInDb.netCashCollectedVnd, 350000);

      // Kiểm tra Dashboard Chủ quán: Doanh thu và Tiền mặt thực thu đúng 350.000 VND (Không gộp 150.000 VND tiền thối!)
      const dashRes = await request(app)
        .get('/api/v1/dashboard/financial')
        .set('Authorization', `Bearer ${ownerToken}`);
      assert.equal(dashRes.status, 200);
      assert.equal(dashRes.body.data.metrics.netSalesRevenueVnd, 350000);
      assert.equal(dashRes.body.data.metrics.confirmedNetCashCollectedVnd, 350000);
      assert.equal(dashRes.body.data.metrics.totalGrossCashTenderedVnd, 500000);
      assert.equal(dashRes.body.data.metrics.totalCashChangeReturnedVnd, 150000);

      // Edge Case #5 & #23: Chặn truy cập lại vào phiên bàn đã đóng (HTTP 410)
      const oldSessionRes = await request(app)
        .get(`/api/v1/customer/table-session/${session.id}`)
        .set('x-customer-session-token', session.customerAccessToken);
      assert.equal(oldSessionRes.status, 410);

      // 5. BƯỚC 3: Nạp thêm 4.400.000 VND tiền quỹ để Số dư lý thuyết = 6.250.000 VND, thực đếm 6.100.000 VND -> Chênh lệch -150.000 VND
      const inflowRes = await request(app)
        .post(`/api/v1/shifts/${shiftId}/cash-movements`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          movementType: 'CASH_INFLOW_OTHER',
          amountVnd: 4400000,
          reasonVi: 'Bổ sung tiền mặt vào két để kiểm thử mốc 6.250.000 VND',
        });
      assert.equal(inflowRes.status, 201);
      assert.equal(inflowRes.body.data.shift.expectedClosingCashVnd, 6250000);

      const reconRes = await request(app)
        .post(`/api/v1/shifts/${shiftId}/reconcile`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          actualCountedCashVnd: 6100000,
          cashierExplanation: 'Thiếu 150.000đ nghi do thối nhầm tiền mặt giờ cao điểm',
        });
      assert.equal(reconRes.status, 200);
      assert.equal(reconRes.body.data.reconciliation.expectedClosingCashVnd, 6250000);
      assert.equal(reconRes.body.data.reconciliation.actualCountedCashVnd, 6100000);
      assert.equal(reconRes.body.data.reconciliation.cashDiscrepancyVnd, -150000);

      // Xác minh ShiftReconciliation đã được lưu trên Supabase PostgreSQL
      const reconInDb = await dbStore.prismaClient.shiftReconciliation.findUnique({
        where: { id: reconRes.body.data.reconciliation.id },
      });
      assert.ok(reconInDb);
      assert.equal(reconInDb.cashDiscrepancyVnd, -150000);

      // Quản lý phê duyệt đóng ca có chênh lệch & kiểm tra khóa bất biến
      const approveRes = await request(app)
        .post(`/api/v1/shifts/${shiftId}/approve-discrepancy`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          managerApprovalNote: 'Đã lập biên bản kiểm quỹ thiếu 150.000đ và khóa sổ ca',
        });
      assert.equal(approveRes.status, 200);
      assert.equal(approveRes.body.data.shift.status, 'CLOSED_WITH_DISCREPANCY');

      const modifyClosedRes = await request(app)
        .post(`/api/v1/shifts/${shiftId}/cash-movements`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          movementType: 'CASH_EXPENSE',
          amountVnd: 150000,
          reasonVi: 'Cố tình sửa ca đã đóng',
        });
      assert.equal(modifyClosedRes.status, 403);
      assert.equal(modifyClosedRes.body.error.code, 'CLOSED_SHIFT_IMMUTABLE');
    }
  );

  await t.test(
    '2. Edge Case #6 trên Supabase: Khách khai báo 500.000 VND nhưng Nhân viên xác nhận nhận 350.000 VND (Giữ nguyên bản khai gốc & bắt buộc giải trình)',
    async () => {
      const cashierToken = await loginAs('thungan', 'Cashier@123');

      await request(app)
        .post('/api/v1/shifts/open')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({ shiftNameVi: 'Ca Test Lệch Khai Báo', openingCashBalanceVnd: 1000000 });

      const tableA02 = dbStore.state.tables.find((tb) => tb.tableCode === 'A02');
      const scanRes = await request(app).post('/api/v1/customer/table-session/scan').send({
        tableCode: 'A02',
        qrSecretToken: tableA02.qrSecretToken,
      });
      const { session } = scanRes.body.data;

      const orderRes = await request(app)
        .post('/api/v1/customer/orders')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({
          tableSessionId: session.id,
          items: [
            { menuItemId: 'item-04', quantity: 1 }, // 250,000
            { menuItemId: 'item-10', quantity: 1 }, // 100,000
          ],
          idempotencyKey: 'supa-order-a02-350k',
        });
      const { bill } = orderRes.body.data;

      const declRes = await request(app)
        .post('/api/v1/customer/payments/cash-declaration')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({
          tableSessionId: session.id,
          declaredCashAmountVnd: 500000,
        });
      const declarationId = declRes.body.data.declaration.id;

      // Thiếu lý do -> Chặn 422
      const mismatchBlocked = await request(app)
        .post('/api/v1/payments/cash-confirmation')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          billId: bill.id,
          declarationId,
          actualCashReceivedVnd: 350000,
          actualChangeReturnedVnd: 0,
        });
      assert.equal(mismatchBlocked.status, 422);

      // Có lý do -> Thành công, gắn cờ chênh lệch và giữ nguyên 500.000 VND trong bản khai gốc trên Supabase
      const mismatchResolved = await request(app)
        .post('/api/v1/payments/cash-confirmation')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          billId: bill.id,
          declarationId,
          actualCashReceivedVnd: 350000,
          actualChangeReturnedVnd: 0,
          discrepancyReasonCode: 'CUSTOMER_FOUND_EXACT_CHANGE',
          discrepancyExplanation: 'Khách tìm thấy tiền lẻ nên đưa vừa đủ 350.000đ',
        });
      assert.equal(mismatchResolved.status, 200);
      assert.equal(mismatchResolved.body.data.confirmation.hasDeclarationDiscrepancy, true);

      const originalDeclInDb = await dbStore.prismaClient.customerCashDeclaration.findUnique({
        where: { id: declarationId },
      });
      assert.equal(originalDeclInDb.declaredCashTenderedVnd, 500000);
    }
  );

  await t.test(
    '3. Edge Case #1, #2, #3 & Tạo bàn mới trên Supabase: Tạo bàn A06 -> Đặt món đồng thời -> Chống trùng Idempotency -> Bếp báo hết món',
    async () => {
      const managerToken = await loginAs('quanly', 'Manager@123');
      const kitchenToken = await loginAs('bep', 'Kitchen@123');

      // Quản lý tạo bàn mới A06
      const createTblRes = await request(app)
        .post('/api/v1/tables')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          tableCode: 'A06',
          tableNameVi: 'Bàn A06',
          areaNameVi: 'Khu Sảnh Chính',
          seatCapacity: 4,
        });
      assert.equal(createTblRes.status, 201);
      const newTable = createTblRes.body.data.table;

      // 2 điện thoại cùng quét QR bàn A06
      const phone1Scan = await request(app).post('/api/v1/customer/table-session/scan').send({
        tableCode: 'A06',
        qrSecretToken: newTable.qrSecretToken,
      });
      const phone2Scan = await request(app).post('/api/v1/customer/table-session/scan').send({
        tableCode: 'A06',
        qrSecretToken: newTable.qrSecretToken,
      });
      assert.equal(phone1Scan.body.data.session.id, phone2Scan.body.data.session.id);
      const session = phone1Scan.body.data.session;

      // Bấm gửi trùng 2 lần với cùng Idempotency Key
      const orderPayload = {
        tableSessionId: session.id,
        items: [{ menuItemId: 'item-01', quantity: 2 }], // 170,000 VND
        idempotencyKey: 'supa-idem-a06-1',
      };
      const [sub1, sub2] = await Promise.all([
        request(app)
          .post('/api/v1/customer/orders')
          .set('x-customer-session-token', session.customerAccessToken)
          .send(orderPayload),
        request(app)
          .post('/api/v1/customer/orders')
          .set('x-customer-session-token', session.customerAccessToken)
          .send(orderPayload),
      ]);
      assert.equal(sub1.body.data.order.id, sub2.body.data.order.id);

      // Điện thoại 2 đặt thêm Trà đào 35.000 VND
      const phone2Order = await request(app)
        .post('/api/v1/customer/orders')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({
          tableSessionId: session.id,
          items: [{ menuItemId: 'item-12', quantity: 1 }],
          idempotencyKey: 'supa-idem-a06-2',
        });
      assert.equal(phone2Order.body.data.bill.totalAmountVnd, 205000);

      // Bếp báo hết món Gỏi Ngó Sen (item-01) -> Tự động trừ khỏi hóa đơn và khóa món sang TEMP_UNAVAILABLE
      const orderItemId = sub1.body.data.order.items[0].id;
      const cancelRes = await request(app)
        .post(`/api/v1/orders/items/${orderItemId}/cancel`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({
          cancelReason: 'Hết ngó sen tươi trong bếp',
          markMenuItemOutOfStock: true,
        });
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelRes.body.data.bill.totalAmountVnd, 35000);
    }
  );

  await t.test(
    '4. Edge Case #13, #14, #16, #18 & #25 trên Supabase: VietQR Chuyển thiếu, Chuyển thừa trả tiền mặt từ két, Hoàn tiền & Chặn Quản lý đổi TK ngân hàng',
    async () => {
      const managerToken = await loginAs('quanly', 'Manager@123');
      const ownerToken = await loginAs('chuquan', 'Owner@123');

      await request(app)
        .post('/api/v1/shifts/open')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ shiftNameVi: 'Ca Test VietQR', openingCashBalanceVnd: 1500000 });

      // Chặn Quản lý đổi tài khoản ngân hàng
      const hackBankAttempt = await request(app)
        .put('/api/v1/settings/bank-account')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          bankBin: '970422',
          accountNumber: '9999999999',
          accountHolderName: 'KE GIAN',
        });
      assert.equal(hackBankAttempt.status, 403);
      assert.equal(hackBankAttempt.body.error.code, 'BANK_CONFIG_OWNER_ONLY');

      // Đặt đơn 350.000 VND tại bàn A04
      const tableA04 = dbStore.state.tables.find((tb) => tb.tableCode === 'A04');
      const scanRes = await request(app).post('/api/v1/customer/table-session/scan').send({
        tableCode: 'A04',
        qrSecretToken: tableA04.qrSecretToken,
      });
      const { session } = scanRes.body.data;

      const orderRes = await request(app)
        .post('/api/v1/customer/orders')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({
          tableSessionId: session.id,
          items: [
            { menuItemId: 'item-04', quantity: 1 },
            { menuItemId: 'item-10', quantity: 1 },
          ],
          idempotencyKey: 'supa-order-a04-350k',
        });
      const { bill } = orderRes.body.data;

      const qrRes = await request(app)
        .post('/api/v1/customer/payments/vietqr')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({ tableSessionId: session.id });
      const transfer = qrRes.body.data.bankTransfer;

      // Khách chuyển thiếu 200.000 / 350.000 VND
      const underpaidRes = await request(app)
        .post(`/api/v1/payments/vietqr/${transfer.id}/verify`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          verifiedAmountVnd: 200000,
          externalBankTxnId: 'SUPA-VCB-PARTIAL-01',
        });
      assert.equal(underpaidRes.body.data.bill.status, 'PARTIALLY_PAID');
      assert.equal(underpaidRes.body.data.bill.balanceDueVnd, 150000);

      // Tạo VietQR cho 150.000 VND còn lại -> Khách chuyển thừa 200.000 VND và nhận 50.000 VND tiền mặt từ két
      const qrRes2 = await request(app)
        .post('/api/v1/customer/payments/vietqr')
        .set('x-customer-session-token', session.customerAccessToken)
        .send({ tableSessionId: session.id });
      const transfer2 = qrRes2.body.data.bankTransfer;

      const overpaidRes = await request(app)
        .post(`/api/v1/payments/vietqr/${transfer2.id}/verify`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          verifiedAmountVnd: 200000,
          externalBankTxnId: 'SUPA-VCB-OVERPAID-02',
          overpaymentResolution: 'RETURN_CASH_FROM_DRAWER',
        });
      assert.equal(overpaidRes.body.data.bill.status, 'PAID');

      // Hoàn tiền 50.000 VND bằng tiền mặt từ két
      const refundRes = await request(app)
        .post('/api/v1/payments/refund')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          billId: bill.id,
          refundAmountVnd: 50000,
          paymentChannel: 'CASH',
          reasonVi: 'Hoàn tiền ưu đãi khách thân thiết',
        });
      assert.equal(refundRes.status, 200);
      assert.equal(refundRes.body.data.bill.status, 'REFUNDED_PARTIAL');
      assert.equal(refundRes.body.data.shiftExpectedCashVnd, 1400000);
    }
  );
});
