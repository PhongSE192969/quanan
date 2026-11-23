// ============================================================================
// UNIT TESTS: FINANCIAL MATH, 3-STEP CASH RECONCILIATION & VIETQR EMVCo
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCustomerCashDeclaration,
  calculateStaffCashConfirmation,
  calculateShiftReconciliation,
  calculateDenominationTotal,
  buildVietQrPayload,
  computeEmvCrc16,
} from '../packages/shared/src/index.js';

test('Unit 1: Bước 1 - Khách khai báo tiền mặt (Bill 350,000 VND, Khách đưa 500,000 VND -> Thối 150,000 VND)', () => {
  const result = calculateCustomerCashDeclaration(350000, 500000);
  assert.equal(result.billAmountDueVnd, 350000);
  assert.equal(result.declaredCashVnd, 500000);
  assert.equal(result.expectedChangeVnd, 150000);
  assert.equal(result.projectedNetRevenueCollectedVnd, 350000);
});

test('Unit 2: Bước 1 - Chặn số tiền khách khai báo nhỏ hơn số tiền hóa đơn hoặc số thập phân', () => {
  assert.throws(() => calculateCustomerCashDeclaration(350000, 300000), /không được nhỏ hơn/);
  assert.throws(() => calculateCustomerCashDeclaration(350000, 350000.5), /số nguyên đồng/);
});

test('Unit 3: Bước 2 - Nhân viên xác nhận thu tiền mặt khớp khai báo (500,000 VND nhận - 150,000 VND thối = 350,000 VND thực thu)', () => {
  const result = calculateStaffCashConfirmation({
    billAmountDueVnd: 350000,
    customerDeclaredCashVnd: 500000,
    actualCashReceivedVnd: 500000,
    actualChangeReturnedVnd: 150000,
  });

  assert.equal(result.netCashCollectedVnd, 350000);
  assert.equal(result.hasDeclarationDiscrepancy, false);
  assert.equal(result.declarationDiscrepancyAmountVnd, 0);
});

test('Unit 4: Bước 2 - Phát hiện chênh lệch khi Khách khai 500,000 VND nhưng Nhân viên xác nhận nhận 350,000 VND', () => {
  const result = calculateStaffCashConfirmation({
    billAmountDueVnd: 350000,
    customerDeclaredCashVnd: 500000,
    actualCashReceivedVnd: 350000,
    actualChangeReturnedVnd: 0,
  });

  assert.equal(result.netCashCollectedVnd, 350000);
  assert.equal(result.hasDeclarationDiscrepancy, true);
  assert.equal(result.declarationDiscrepancyAmountVnd, -150000);
});

test('Unit 5: Bước 2 - Chặn nhân viên nhập sai toán học tiền thối (Nhận 500k, Bill 350k nhưng nhập thối 100k)', () => {
  assert.throws(
    () =>
      calculateStaffCashConfirmation({
        billAmountDueVnd: 350000,
        customerDeclaredCashVnd: 500000,
        actualCashReceivedVnd: 500000,
        actualChangeReturnedVnd: 100000,
      }),
    /không khớp với số tiền hóa đơn/
  );
});

test('Unit 6: Bước 3 - Đối soát két tiền cuối ca (Expected 6,250,000 VND vs Actual 6,100,000 VND -> Discrepancy -150,000 VND)', () => {
  const result = calculateShiftReconciliation({
    openingCashBalanceVnd: 1500000,
    confirmedNetCashCollectionsVnd: 5000000,
    otherCashInflowsVnd: 100000,
    cashRefundsVnd: 150000,
    authorizedCashExpensesVnd: 200000,
    cashTransfersOutVnd: 0,
    actualCountedCashVnd: 6100000,
  });

  assert.equal(result.expectedClosingCashVnd, 6250000);
  assert.equal(result.actualCountedCashVnd, 6100000);
  assert.equal(result.cashDiscrepancyVnd, -150000);
  assert.equal(result.discrepancyType, 'SHORTAGE');
  assert.equal(result.isBalanced, false);
});

test('Unit 7: Bước 3 - Kiểm đếm theo bảng kê mệnh giá tờ tiền Việt Nam', () => {
  const total = calculateDenominationTotal({
    500000: 10, // 5,000,000
    200000: 5,  // 1,000,000
    50000: 2,   //   100,000
  });
  assert.equal(total, 6100000);
});

test('Unit 8: Sinh mã VietQR động chuẩn EMVCo / NAPAS 247 có CRC16 hợp lệ', () => {
  const qr = buildVietQrPayload({
    bankBin: '970436',
    accountNumber: '1029384756',
    accountHolderName: 'NHA HANG QUE HUONG',
    amountVnd: 350000,
    paymentReference: 'HD1028 A01',
  });

  assert.equal(qr.amountVnd, 350000);
  assert.equal(qr.paymentReference, 'HD1028 A01');
  assert.ok(qr.emvPayload.startsWith('000201010212'));
  assert.ok(qr.emvPayload.includes('5406350000'));
  const bodyWithoutCrc = qr.emvPayload.slice(0, -4);
  const expectedCrc = computeEmvCrc16(bodyWithoutCrc);
  assert.equal(qr.emvPayload.slice(-4), expectedCrc);
});
