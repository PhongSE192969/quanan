// ============================================================================
// HẰNG SỐ NGHIỆP VỤ & TRẠNG THÁI TIẾNG VIỆT (SHARED DOMAIN CONSTANTS)
// ============================================================================

export const ROLES = Object.freeze({
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
  CASHIER_STAFF: 'CASHIER_STAFF',
  KITCHEN_STAFF: 'KITCHEN_STAFF',
  CUSTOMER: 'CUSTOMER',
});

export const ROLE_LABELS_VI = Object.freeze({
  OWNER: 'Chủ nhà hàng',
  MANAGER: 'Quản lý nhà hàng',
  CASHIER_STAFF: 'Thu ngân / Phục vụ',
  KITCHEN_STAFF: 'Nhân viên bếp',
  CUSTOMER: 'Khách hàng',
});

export const TABLE_STATUS = Object.freeze({
  IDLE: 'IDLE',
  OCCUPIED: 'OCCUPIED',
  BILL_REQUESTED: 'BILL_REQUESTED',
  PAYMENT_PROCESSING: 'PAYMENT_PROCESSING',
});

export const TABLE_STATUS_LABELS_VI = Object.freeze({
  IDLE: 'Bàn trống',
  OCCUPIED: 'Đang có khách',
  BILL_REQUESTED: 'Chờ thanh toán',
  PAYMENT_PROCESSING: 'Đang xử lý thanh toán',
});

export const SESSION_STATUS = Object.freeze({
  PENDING_ACTIVATION: 'PENDING_ACTIVATION',
  ACTIVE: 'ACTIVE',
  BILL_REQUESTED: 'BILL_REQUESTED',
  PAYMENT_IN_PROGRESS: 'PAYMENT_IN_PROGRESS',
  PAID: 'PAID',
  CLOSED: 'CLOSED',
  CANCELLED: 'CANCELLED',
});

export const SESSION_STATUS_LABELS_VI = Object.freeze({
  PENDING_ACTIVATION: 'Chờ nhân viên xác nhận bàn',
  ACTIVE: 'Đang phục vụ',
  BILL_REQUESTED: 'Khách yêu cầu thanh toán',
  PAYMENT_IN_PROGRESS: 'Đang thanh toán (Đã khóa thêm món)',
  PAID: 'Đã thanh toán',
  CLOSED: 'Đã đóng phiên',
  CANCELLED: 'Đã hủy phiên',
});

export const MENU_AVAILABILITY = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  TEMP_UNAVAILABLE: 'TEMP_UNAVAILABLE',
  DISCONTINUED: 'DISCONTINUED',
});

export const MENU_AVAILABILITY_LABELS_VI = Object.freeze({
  AVAILABLE: 'Đang bán',
  TEMP_UNAVAILABLE: 'Tạm hết hàng',
  DISCONTINUED: 'Ngừng kinh doanh',
});

export const ORDER_STATUS = Object.freeze({
  SUBMITTED: 'SUBMITTED',
  ACCEPTED: 'ACCEPTED',
  PREPARING: 'PREPARING',
  READY: 'READY',
  SERVED: 'SERVED',
  CANCELLED: 'CANCELLED',
});

export const ORDER_STATUS_LABELS_VI = Object.freeze({
  SUBMITTED: 'Chờ xác nhận',
  ACCEPTED: 'Bếp đã nhận',
  PREPARING: 'Đang chế biến',
  READY: 'Món đã xong',
  SERVED: 'Đã phục vụ',
  CANCELLED: 'Đã hủy',
});

export const BILL_STATUS = Object.freeze({
  OPEN_DRAFT: 'OPEN_DRAFT',
  BILL_REQUESTED: 'BILL_REQUESTED',
  LOCKED_FOR_PAYMENT: 'LOCKED_FOR_PAYMENT',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  PAID: 'PAID',
  REFUNDED_PARTIAL: 'REFUNDED_PARTIAL',
  REFUNDED_FULL: 'REFUNDED_FULL',
  VOIDED: 'VOIDED',
});

export const BILL_STATUS_LABELS_VI = Object.freeze({
  OPEN_DRAFT: 'Đang tạm tính',
  BILL_REQUESTED: 'Chờ thanh toán',
  LOCKED_FOR_PAYMENT: 'Đang xử lý thanh toán',
  PARTIALLY_PAID: 'Đã thu một phần',
  PAID: 'Đã thanh toán đủ',
  REFUNDED_PARTIAL: 'Đã hoàn tiền một phần',
  REFUNDED_FULL: 'Đã hoàn tiền toàn bộ',
  VOIDED: 'Đã hủy hóa đơn',
});

export const PAYMENT_METHOD = Object.freeze({
  CASH: 'CASH',
  VIETQR: 'VIETQR',
});

export const PAYMENT_METHOD_LABELS_VI = Object.freeze({
  CASH: 'Tiền mặt',
  VIETQR: 'Chuyển khoản VietQR',
});

export const CASH_DECLARATION_STATUS = Object.freeze({
  DECLARED: 'DECLARED',
  HANDOVER_CLAIMED: 'HANDOVER_CLAIMED',
  CONFIRMED: 'CONFIRMED',
  CONFIRMED_WITH_MISMATCH: 'CONFIRMED_WITH_MISMATCH',
  SUPERSEDED: 'SUPERSEDED',
  REJECTED_NOT_RECEIVED: 'REJECTED_NOT_RECEIVED',
});

export const CASH_DECLARATION_STATUS_LABELS_VI = Object.freeze({
  DECLARED: 'Khách đã khai báo số tiền đưa',
  HANDOVER_CLAIMED: 'Khách báo đã đưa tiền cho nhân viên',
  CONFIRMED: 'Nhân viên đã xác nhận khớp',
  CONFIRMED_WITH_MISMATCH: 'Đã xác nhận (Có chênh lệch khai báo)',
  SUPERSEDED: 'Đã hủy do cập nhật hóa đơn',
  REJECTED_NOT_RECEIVED: 'Từ chối (Chưa nhận được tiền mặt)',
});

export const CASH_DISCREPANCY_REASONS = Object.freeze({
  CUSTOMER_FOUND_EXACT_CHANGE: 'Khách tìm thấy tiền lẻ nên đưa vừa đủ',
  CUSTOMER_TYPO_IN_DECLARATION: 'Khách nhập nhầm mệnh giá trên điện thoại',
  DIFFERENT_DENOMINATION_HANDED: 'Khách đổi mệnh giá tờ tiền khi đưa thực tế',
  PARTIAL_CASH_COMBINED_PAYMENT: 'Khách thanh toán kết hợp nhiều lần',
  DISPUTED_AMOUNT_MANAGER_CHECKED: 'Đã đối chiếu trực tiếp với khách tại bàn',
});

export const BANK_TRANSFER_STATUS = Object.freeze({
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  CUSTOMER_CLAIMED_TRANSFERRED: 'CUSTOMER_CLAIMED_TRANSFERRED',
  VERIFIED: 'VERIFIED',
  UNDERPAID: 'UNDERPAID',
  OVERPAID: 'OVERPAID',
  DUPLICATE: 'DUPLICATE',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
});

export const BANK_TRANSFER_STATUS_LABELS_VI = Object.freeze({
  PENDING_VERIFICATION: 'Chờ khách chuyển khoản',
  CUSTOMER_CLAIMED_TRANSFERRED: 'Khách báo đã chuyển — Chờ xác thực ngân hàng',
  VERIFIED: 'Đã xác thực tiền vào tài khoản',
  UNDERPAID: 'Chuyển khoản thiếu tiền',
  OVERPAID: 'Chuyển khoản thừa tiền',
  DUPLICATE: 'Chuyển khoản trùng lặp',
  REJECTED: 'Từ chối (Chưa nhận được tiền)',
  SUPERSEDED: 'Mã QR cũ đã hủy do cập nhật hóa đơn',
});

export const SHIFT_STATUS = Object.freeze({
  OPEN: 'OPEN',
  CLOSING_COUNT: 'CLOSING_COUNT',
  PENDING_MANAGER_APPROVAL: 'PENDING_MANAGER_APPROVAL',
  CLOSED_BALANCED: 'CLOSED_BALANCED',
  CLOSED_WITH_DISCREPANCY: 'CLOSED_WITH_DISCREPANCY',
  LOCKED: 'LOCKED',
});

export const SHIFT_STATUS_LABELS_VI = Object.freeze({
  OPEN: 'Ca đang mở',
  CLOSING_COUNT: 'Đang kiểm quỹ cuối ca',
  PENDING_MANAGER_APPROVAL: 'Chờ quản lý duyệt chênh lệch',
  CLOSED_BALANCED: 'Đã đóng ca (Khớp quỹ 100%)',
  CLOSED_WITH_DISCREPANCY: 'Đã đóng ca (Có chênh lệch đã giải trình)',
  LOCKED: 'Đã khóa sổ ca',
});

export const CASH_MOVEMENT_TYPE = Object.freeze({
  OPENING_FLOAT: 'OPENING_FLOAT',
  CASH_SALE_COLLECTION: 'CASH_SALE_COLLECTION',
  CASH_INFLOW_OTHER: 'CASH_INFLOW_OTHER',
  CASH_REFUND: 'CASH_REFUND',
  CASH_EXPENSE: 'CASH_EXPENSE',
  OVERPAYMENT_CASH_CHANGE_OUT: 'OVERPAYMENT_CASH_CHANGE_OUT',
  CASH_TRANSFER_OUT: 'CASH_TRANSFER_OUT',
});

export const CASH_MOVEMENT_TYPE_LABELS_VI = Object.freeze({
  OPENING_FLOAT: 'Tiền quỹ đầu ca',
  CASH_SALE_COLLECTION: 'Thu tiền mặt bán hàng',
  CASH_INFLOW_OTHER: 'Thu tiền mặt khác (Nạp thêm tiền lẻ)',
  CASH_REFUND: 'Chi hoàn tiền mặt cho khách',
  CASH_EXPENSE: 'Chi phí vận hành tiền mặt được duyệt',
  OVERPAYMENT_CASH_CHANGE_OUT: 'Trả tiền thừa cho khách chuyển khoản dư',
  CASH_TRANSFER_OUT: 'Rút tiền khỏi két nộp về quỹ chính',
});

export const VND_DENOMINATIONS = Object.freeze([
  500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000,
]);

export const VIETNAMESE_BANKS = Object.freeze([
  { bin: '970436', shortName: 'Vietcombank', fullName: 'Ngân hàng TMCP Ngoại thương Việt Nam' },
  { bin: '970422', shortName: 'MBBank', fullName: 'Ngân hàng TMCP Quân Đội' },
  { bin: '970407', shortName: 'Techcombank', fullName: 'Ngân hàng TMCP Kỹ thương Việt Nam' },
  { bin: '970415', shortName: 'VietinBank', fullName: 'Ngân hàng TMCP Công thương Việt Nam' },
  { bin: '970418', shortName: 'BIDV', fullName: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam' },
  { bin: '970416', shortName: 'ACB', fullName: 'Ngân hàng TMCP Á Châu' },
  { bin: '970432', shortName: 'VPBank', fullName: 'Ngân hàng TMCP Việt Nam Thịnh Vượng' },
  { bin: '970423', shortName: 'TPBank', fullName: 'Ngân hàng TMCP Tiên Phong' },
]);
