// ============================================================================
// CÔNG CỤ TÍNH TOÁN TÀI CHÍNH SỐ NGUYÊN VND AN TOÀN (SAFE INTEGER VND FINANCE)
// Tuyệt đối không dùng số thực dấu phẩy động (floating-point) cho tiền tệ
// ============================================================================

/**
 * Kiểm tra một giá trị có phải là số nguyên VND hợp lệ hay không
 */
export function assertSafeIntegerVnd(amount, fieldName = 'Số tiền') {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) {
    throw new Error(`${fieldName} phải là số nguyên đồng (VND) hợp lệ.`);
  }
  return amount;
}

/**
 * Kiểm tra số tiền nguyên dương hoặc không âm
 */
export function assertNonNegativeVnd(amount, fieldName = 'Số tiền') {
  assertSafeIntegerVnd(amount, fieldName);
  if (amount < 0) {
    throw new Error(`${fieldName} không được nhỏ hơn 0 ₫.`);
  }
  return amount;
}

/**
 * Định dạng tiền tệ tiếng Việt chuẩn: 350000 -> "350.000 ₫"
 */
export function formatVnd(amount) {
  const safeVal = Number.isFinite(Number(amount)) ? Math.trunc(Number(amount)) : 0;
  return new Intl.NumberFormat('vi-VN').format(safeVal) + ' ₫';
}

/**
 * Bước 1: Tính tiền thừa dự kiến khi khách khai báo tiền mặt
 * @param {number} billAmountDueVnd - Số tiền hóa đơn cần thanh toán (VD: 350000)
 * @param {number} declaredCashVnd - Số tiền mặt khách khai báo đưa (VD: 500000)
 */
export function calculateCustomerCashDeclaration(billAmountDueVnd, declaredCashVnd) {
  assertNonNegativeVnd(billAmountDueVnd, 'Số tiền hóa đơn');
  assertNonNegativeVnd(declaredCashVnd, 'Số tiền khách đưa');

  if (billAmountDueVnd <= 0) {
    throw new Error('Hóa đơn không có số dư cần thanh toán.');
  }
  if (declaredCashVnd < billAmountDueVnd) {
    throw new Error(
      `Số tiền mặt khách đưa (${formatVnd(declaredCashVnd)}) không được nhỏ hơn số tiền cần thanh toán (${formatVnd(billAmountDueVnd)}).`
    );
  }
  if (declaredCashVnd % 500 !== 0) {
    throw new Error('Số tiền mặt VND phải là bội số hợp lệ của 500 ₫ hoặc 1.000 ₫.');
  }

  const expectedChangeVnd = declaredCashVnd - billAmountDueVnd;

  return {
    billAmountDueVnd,
    declaredCashVnd,
    expectedChangeVnd,
    // Tiền thừa dự kiến KHÔNG bao giờ được cộng vào doanh thu
    projectedNetRevenueCollectedVnd: billAmountDueVnd,
  };
}

/**
 * Bước 2: Xác thực thu tiền mặt của nhân viên và phát hiện chênh lệch với khai báo của khách
 */
export function calculateStaffCashConfirmation({
  billAmountDueVnd,
  customerDeclaredCashVnd,
  actualCashReceivedVnd,
  actualChangeReturnedVnd,
}) {
  assertNonNegativeVnd(billAmountDueVnd, 'Số tiền hóa đơn cần thu');
  assertNonNegativeVnd(actualCashReceivedVnd, 'Số tiền mặt thực nhận');
  assertNonNegativeVnd(actualChangeReturnedVnd, 'Số tiền thừa trả lại khách');

  if (actualCashReceivedVnd < billAmountDueVnd) {
    throw new Error(
      `Số tiền mặt thực nhận (${formatVnd(actualCashReceivedVnd)}) nhỏ hơn số tiền cần thu của hóa đơn (${formatVnd(billAmountDueVnd)}).`
    );
  }

  const expectedChangeFromReceivedVnd = actualCashReceivedVnd - billAmountDueVnd;
  const netCashCollectedVnd = actualCashReceivedVnd - actualChangeReturnedVnd;
  const changeCalculationErrorVnd = actualChangeReturnedVnd - expectedChangeFromReceivedVnd;

  if (netCashCollectedVnd !== billAmountDueVnd) {
    throw new Error(
      `Tiền mặt thực thu (${formatVnd(netCashCollectedVnd)} = Thực nhận ${formatVnd(actualCashReceivedVnd)} - Tiền thối ${formatVnd(actualChangeReturnedVnd)}) không khớp với số tiền hóa đơn cần thanh toán (${formatVnd(billAmountDueVnd)}). Vui lòng kiểm tra lại tiền thối!`
    );
  }

  const hasDeclarationDiscrepancy =
    customerDeclaredCashVnd !== null &&
    customerDeclaredCashVnd !== undefined &&
    actualCashReceivedVnd !== customerDeclaredCashVnd;

  const declarationDiscrepancyAmountVnd = hasDeclarationDiscrepancy
    ? actualCashReceivedVnd - customerDeclaredCashVnd
    : 0;

  return {
    billAmountDueVnd,
    customerDeclaredCashVnd: customerDeclaredCashVnd ?? null,
    actualCashReceivedVnd,
    actualChangeReturnedVnd,
    netCashCollectedVnd, // Luôn đúng bằng số tiền thanh toán cho hóa đơn (VD: 350.000 ₫), KHÔNG phải 500.000 ₫
    hasDeclarationDiscrepancy,
    declarationDiscrepancyAmountVnd,
    changeCalculationErrorVnd,
  };
}

/**
 * Bước 3: Tính toán đối soát két tiền cuối ca (End-of-Shift Cash Reconciliation)
 *
 * Expected Closing Cash =
 *   Opening Cash
 *   + Confirmed Net Cash Collections
 *   + Other Valid Cash Inflows
 *   - Cash Refunds
 *   - Authorized Cash Expenses
 *   - Cash Transfers Out (bao gồm cả trả tiền thừa bằng tiền mặt cho chuyển khoản dư)
 *
 * Cash Discrepancy = Actual Counted Cash - Expected Closing Cash
 */
export function calculateShiftReconciliation({
  openingCashBalanceVnd = 0,
  confirmedNetCashCollectionsVnd = 0,
  otherCashInflowsVnd = 0,
  cashRefundsVnd = 0,
  authorizedCashExpensesVnd = 0,
  cashTransfersOutVnd = 0,
  actualCountedCashVnd = 0,
}) {
  assertNonNegativeVnd(openingCashBalanceVnd, 'Số dư tiền mặt đầu ca');
  assertNonNegativeVnd(confirmedNetCashCollectionsVnd, 'Tổng tiền mặt thực thu');
  assertNonNegativeVnd(otherCashInflowsVnd, 'Thu tiền mặt khác');
  assertNonNegativeVnd(cashRefundsVnd, 'Tổng hoàn tiền mặt');
  assertNonNegativeVnd(authorizedCashExpensesVnd, 'Tổng chi phí tiền mặt được duyệt');
  assertNonNegativeVnd(cashTransfersOutVnd, 'Tổng rút quỹ / chuyển tiền ra');
  assertNonNegativeVnd(actualCountedCashVnd, 'Tiền mặt kiểm đếm thực tế');

  const expectedClosingCashVnd =
    openingCashBalanceVnd +
    confirmedNetCashCollectionsVnd +
    otherCashInflowsVnd -
    cashRefundsVnd -
    authorizedCashExpensesVnd -
    cashTransfersOutVnd;

  const cashDiscrepancyVnd = actualCountedCashVnd - expectedClosingCashVnd;

  let discrepancyType = 'BALANCED';
  if (cashDiscrepancyVnd < 0) {
    discrepancyType = 'SHORTAGE'; // Thiếu quỹ (VD: -150.000 ₫)
  } else if (cashDiscrepancyVnd > 0) {
    discrepancyType = 'OVERAGE'; // Thừa quỹ (VD: +150.000 ₫)
  }

  return {
    openingCashBalanceVnd,
    confirmedNetCashCollectionsVnd,
    otherCashInflowsVnd,
    cashRefundsVnd,
    authorizedCashExpensesVnd,
    cashTransfersOutVnd,
    expectedClosingCashVnd,
    actualCountedCashVnd,
    cashDiscrepancyVnd,
    discrepancyType,
    isBalanced: cashDiscrepancyVnd === 0,
  };
}

/**
 * Tính tổng tiền mặt từ bảng kê số lượng tờ tiền theo mệnh giá
 */
export function calculateDenominationTotal(denominationCounts = {}) {
  let total = 0;
  for (const [denomStr, countVal] of Object.entries(denominationCounts)) {
    const denom = Number(denomStr);
    const count = Number(countVal);
    if (Number.isSafeInteger(denom) && denom > 0 && Number.isSafeInteger(count) && count > 0) {
      total += denom * count;
    }
  }
  return total;
}

/**
 * Tạo gợi ý các mệnh giá tiền mặt khách thường đưa dựa trên số tiền hóa đơn
 */
export function getSuggestedCashAmounts(billAmountVnd) {
  if (!billAmountVnd || billAmountVnd <= 0) return [];
  const suggestions = new Set([billAmountVnd]);
  const roundTargets = [10000, 20000, 50000, 100000, 200000, 500000];
  for (const step of roundTargets) {
    const rounded = Math.ceil(billAmountVnd / step) * step;
    if (rounded >= billAmountVnd) {
      suggestions.add(rounded);
    }
  }
  if (billAmountVnd <= 500000) suggestions.add(500000);
  if (billAmountVnd <= 1000000 && billAmountVnd > 400000) suggestions.add(1000000);
  return Array.from(suggestions)
    .sort((a, b) => a - b)
    .slice(0, 5);
}
