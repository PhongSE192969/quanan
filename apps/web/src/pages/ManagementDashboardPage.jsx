// ============================================================================
// CENTRAL MANAGEMENT, CASHIER, KITCHEN & OWNER DASHBOARD (100% TIẾNG VIỆT)
// Bao gồm 7 phân hệ vận hành thực tế:
//   1. Tổng quan Tài chính Chủ quán (5 chỉ số tài chính độc lập + Sổ cái + Ngoại lệ)
//   2. Sơ đồ Bàn & Mã QR (10 bàn, In mã QR, Xác nhận bàn có khách)
//   3. Thu ngân & Xác nhận Thanh toán (Bước 2 Tiền mặt + Xác thực VietQR + Hoàn tiền)
//   4. Màn hình Bếp KDS (Nhận đơn, Đang nấu, Đã xong, Đã phục vụ, Báo hết món)
//   5. Quản lý Thực đơn (Thêm/Sửa món, Bật/Tắt Đang bán / Tạm hết hàng / Ngừng KD)
//   6. Quản lý Ca & Đối soát Két tiền Cuối ca (Bước 3: Mở ca, Thu/Chi két, Đếm tiền & Khóa sổ)
//   7. Nhân sự, Nhật ký Kiểm toán & Cấu hình Ngân hàng VietQR (Owner-only)
// ============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  LayoutDashboard,
  QrCode,
  Banknote,
  ChefHat,
  UtensilsCrossed,
  Vault,
  ShieldAlert,
  LogOut,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Plus,
  Building2,
  FileText,
  Users,
  Sparkles,
  ArrowUpRight,
  Lock,
} from 'lucide-react';
import {
  ROLES,
  ROLE_LABELS_VI,
  TABLE_STATUS_LABELS_VI,
  SESSION_STATUS,
  SESSION_STATUS_LABELS_VI,
  MENU_AVAILABILITY,
  MENU_AVAILABILITY_LABELS_VI,
  ORDER_STATUS,
  ORDER_STATUS_LABELS_VI,
  BILL_STATUS,
  BILL_STATUS_LABELS_VI,
  CASH_DECLARATION_STATUS,
  CASH_DECLARATION_STATUS_LABELS_VI,
  CASH_DISCREPANCY_REASONS,
  BANK_TRANSFER_STATUS_LABELS_VI,
  SHIFT_STATUS,
  SHIFT_STATUS_LABELS_VI,
  CASH_MOVEMENT_TYPE,
  CASH_MOVEMENT_TYPE_LABELS_VI,
  formatVnd,
} from '@qr-restaurant/shared';
import { apiRequest, getSocket, setStoredStaffAuth } from '../api/client.js';

export default function ManagementDashboardPage({ user, onLogout }) {
  const defaultSection =
    user.roleCode === ROLES.KITCHEN_STAFF
      ? 'KITCHEN'
      : user.roleCode === ROLES.CASHIER_STAFF
      ? 'PAYMENTS'
      : 'OVERVIEW';

  const [activeSection, setActiveSection] = useState(defaultSection);
  const [healthInfo, setHealthInfo] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);
  const [menuAdmin, setMenuAdmin] = useState({ categories: [], items: [], availabilityLogs: [] });
  const [shiftsData, setShiftsData] = useState({ activeShift: null, shifts: [] });
  const [employees, setEmployees] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [settingsData, setSettingsData] = useState({ restaurant: null, activeBankConfig: null, supportedBanks: [] });

  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  // Form states: Step 2 Cash Confirmation
  const [selectedBillForCash, setSelectedBillForCash] = useState(null);
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [cashChangeInput, setCashChangeInput] = useState('0');
  const [discrepancyReasonCode, setDiscrepancyReasonCode] = useState('CUSTOMER_FOUND_EXACT_CHANGE');
  const [discrepancyExplanation, setDiscrepancyExplanation] = useState('');

  // Form states: Manual VietQR Verification
  const [selectedTransferForVerify, setSelectedTransferForVerify] = useState(null);
  const [verifiedBankAmountInput, setVerifiedBankAmountInput] = useState('');
  const [externalBankTxnIdInput, setExternalBankTxnIdInput] = useState('');
  const [bankVerifyNoteInput, setBankVerifyNoteInput] = useState('');
  const [overpaymentResolution, setOverpaymentResolution] = useState('RETURN_CASH_FROM_DRAWER');

  // Form states: Post-payment Refund
  const [selectedBillForRefund, setSelectedBillForRefund] = useState(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundChannelInput, setRefundChannelInput] = useState('CASH');
  const [refundReasonInput, setRefundReasonInput] = useState('');

  // Form states: Step 3 Shift Reconciliation & Movements
  const [actualCountedCashInput, setActualCountedCashInput] = useState('');
  const [cashierReconExplanation, setCashierReconExplanation] = useState('');
  const [managerReconNote, setManagerReconNote] = useState('');
  const [newShiftName, setNewShiftName] = useState('Ca Tối (16:00 - 23:00)');
  const [newShiftOpeningCash, setNewShiftOpeningCash] = useState('1500000');
  const [movementTypeInput, setMovementTypeInput] = useState(CASH_MOVEMENT_TYPE.CASH_EXPENSE);
  const [movementAmountInput, setMovementAmountInput] = useState('');
  const [movementReasonInput, setMovementReasonInput] = useState('');

  // Form states: New Menu Item
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuCategory, setNewMenuCategory] = useState('cat-01');
  const [newMenuPrice, setNewMenuPrice] = useState('65000');
  const [newMenuDesc, setNewMenuDesc] = useState('');

  // Form states: New Restaurant Table
  const [newTableCode, setNewTableCode] = useState('');
  const [newTableName, setNewTableName] = useState('');
  const [newTableArea, setNewTableArea] = useState('Khu Sảnh Chính (Tầng 1)');
  const [newTableSeats, setNewTableSeats] = useState('4');

  // Form states: Owner Bank Account Update
  const [bankBinInput, setBankBinInput] = useState('970436');
  const [bankAccNumberInput, setBankAccNumberInput] = useState('');
  const [bankHolderInput, setBankHolderInput] = useState('');
  const [ownerPasswordInput, setOwnerPasswordInput] = useState('');

  // Form states: Supabase Connection Config
  const [supabaseDbUrlInput, setSupabaseDbUrlInput] = useState('');
  const [supabaseDirectUrlInput, setSupabaseDirectUrlInput] = useState('');
  const [supabaseTestStatus, setSupabaseTestStatus] = useState(null);

  // Modal Print QR
  const [qrModalTable, setQrModalTable] = useState(null);

  const notify = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 5000);
  };

  const isManagerOrOwner = [ROLES.OWNER, ROLES.MANAGER].includes(user.roleCode);

  const loadAllData = useCallback(async () => {
    try {
      const promises = [
        apiRequest('/health'),
        apiRequest('/tables'),
        apiRequest('/orders'),
        apiRequest('/menu/admin'),
      ];

      const [healthRes, tablesRes, ordersRes, menuRes] = await Promise.all(promises);
      setHealthInfo(healthRes);
      setTables(tablesRes.tables || []);
      setOrders(ordersRes.orders || []);
      setMenuAdmin(menuRes);

      if (user.roleCode !== ROLES.KITCHEN_STAFF) {
        const shiftsRes = await apiRequest('/shifts');
        setShiftsData(shiftsRes);
        if (shiftsRes.activeShift && !actualCountedCashInput) {
          setActualCountedCashInput(String(shiftsRes.activeShift.expectedClosingCashVnd));
        }
      }

      if (isManagerOrOwner) {
        const [dashRes, empRes, audRes, setRes] = await Promise.all([
          apiRequest('/dashboard/financial'),
          apiRequest('/employees'),
          apiRequest('/audit-logs'),
          apiRequest('/settings'),
        ]);
        setDashboardData(dashRes);
        setEmployees(empRes.employees || []);
        setAuditLogs(audRes.auditLogs || []);
        setSettingsData(setRes);
        if (setRes.activeBankConfig && !bankAccNumberInput) {
          setBankBinInput(setRes.activeBankConfig.bankBin);
          setBankAccNumberInput(setRes.activeBankConfig.accountNumber);
          setBankHolderInput(setRes.activeBankConfig.accountHolderName);
        }
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [user.roleCode, isManagerOrOwner, actualCountedCashInput, bankAccNumberInput]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Kết nối Socket.IO cho nhân viên / quản lý / bếp
  useEffect(() => {
    const socket = getSocket();
    const token = localStorage.getItem('qr_staff_token');
    if (token) {
      socket.emit('auth:staff', token);
    }

    const handleRefresh = () => loadAllData();
    socket.on('order:new', (p) => {
      notify(`Đơn gọi món mới từ Bàn ${p.tableCode}!`, 'success');
      loadAllData();
    });
    socket.on('order:status_changed', handleRefresh);
    socket.on('order:item_cancelled', handleRefresh);
    socket.on('payment:cash_declared', (p) => {
      notify(
        `Bàn ${p.tableCode} khai báo thanh toán tiền mặt: Khách đưa ${formatVnd(
          p.declaration.declaredCashTenderedVnd
        )} (Cần thối ${formatVnd(p.declaration.expectedChangeVnd)})!`,
        'warning'
      );
      loadAllData();
    });
    socket.on('payment:cash_confirmed', handleRefresh);
    socket.on('payment:vietqr_generated', handleRefresh);
    socket.on('payment:vietqr_customer_claimed', (p) => {
      notify(
        `Bàn ${p.tableCode} báo đã chuyển khoản VietQR (${formatVnd(
          p.expectedAmountVnd
        )}). Vui lòng kiểm tra biến động số dư ngân hàng!`,
        'warning'
      );
      loadAllData();
    });
    socket.on('payment:vietqr_verified', handleRefresh);
    socket.on('shift:reconciled', handleRefresh);
    socket.on('security:alert', (p) => {
      notify(p.message, 'error');
      loadAllData();
    });

    return () => {
      socket.off('order:new');
      socket.off('order:status_changed', handleRefresh);
      socket.off('order:item_cancelled', handleRefresh);
      socket.off('payment:cash_declared');
      socket.off('payment:cash_confirmed', handleRefresh);
      socket.off('payment:vietqr_generated', handleRefresh);
      socket.off('payment:vietqr_customer_claimed');
      socket.off('payment:vietqr_verified', handleRefresh);
      socket.off('shift:reconciled', handleRefresh);
      socket.off('security:alert');
    };
  }, [loadAllData]);

  // ============================================================================
  // HANDLERS
  // ============================================================================

  const handleActivateSession = async (sessionId) => {
    setBusy(true);
    try {
      await apiRequest(`/tables/sessions/${sessionId}/activate`, { method: 'POST' });
      notify('Đã kích hoạt phiên bàn và chuyển đơn xuống bếp!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOrderStatusChange = async (orderId, status) => {
    let cancelReason = null;
    if (status === ORDER_STATUS.CANCELLED) {
      cancelReason = window.prompt('Nhập lý do hủy đơn gọi món:', 'Khách yêu cầu hủy món');
      if (!cancelReason) return;
    }
    setBusy(true);
    try {
      await apiRequest(`/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { status, cancelReason },
      });
      notify(`Đã cập nhật trạng thái đơn sang: ${ORDER_STATUS_LABELS_VI[status]}`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrderItem = async (orderItemId, itemNameVi, markOutOfStock = false) => {
    const defaultReason = markOutOfStock
      ? `Bếp báo hết nguyên liệu món ${itemNameVi}`
      : 'Khách đổi ý hủy món';
    const reason = window.prompt(`Nhập lý do hủy món "${itemNameVi}":`, defaultReason);
    if (!reason) return;
    setBusy(true);
    try {
      await apiRequest(`/orders/items/${orderItemId}/cancel`, {
        method: 'POST',
        body: {
          cancelReason: reason,
          markMenuItemOutOfStock: markOutOfStock,
        },
      });
      notify(
        markOutOfStock
          ? `Đã hủy món "${itemNameVi}" khỏi hóa đơn và chuyển món sang Tạm hết hàng!`
          : `Đã hủy món "${itemNameVi}" và cập nhật lại hóa đơn!`,
        'success'
      );
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openStep2CashModal = (tableObj) => {
    const bill = tableObj.activeBill;
    const decl = tableObj.pendingCashDeclaration;
    if (!bill) return;
    setSelectedBillForCash({
      bill,
      declaration: decl,
      tableCode: tableObj.tableCode,
    });
    const initialReceived = decl ? decl.declaredCashTenderedVnd : bill.balanceDueVnd;
    setCashReceivedInput(String(initialReceived));
    setCashChangeInput(String(Math.max(0, initialReceived - bill.balanceDueVnd)));
    setDiscrepancyExplanation('');
  };

  // BƯỚC 2: XÁC NHẬN THU TIỀN MẶT VẬT LÝ
  const handleConfirmStaffCash = async (e) => {
    e.preventDefault();
    if (!selectedBillForCash) return;
    setBusy(true);
    try {
      const received = Math.trunc(Number(cashReceivedInput));
      const change = Math.trunc(Number(cashChangeInput));
      await apiRequest('/payments/cash-confirmation', {
        method: 'POST',
        body: {
          billId: selectedBillForCash.bill.id,
          declarationId: selectedBillForCash.declaration?.id || null,
          actualCashReceivedVnd: received,
          actualChangeReturnedVnd: change,
          discrepancyReasonCode,
          discrepancyExplanation,
          idempotencyKey: `sconf-${selectedBillForCash.bill.id}-${Date.now()}`,
        },
      });
      notify(
        `Đã xác nhận thu tiền mặt Bàn ${selectedBillForCash.tableCode}: Thực thu ${formatVnd(
          received - change
        )} vào két ca hiện tại!`,
        'success'
      );
      setSelectedBillForCash(null);
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectCashDeclaration = async (declarationId) => {
    const reasonVi = window.prompt(
      'Nhập lý do từ chối khai báo tiền mặt của khách:',
      'Nhân viên chưa nhận được tiền mặt thực tế từ khách tại bàn'
    );
    if (!reasonVi) return;
    setBusy(true);
    try {
      await apiRequest(`/payments/cash-declaration/${declarationId}/reject`, {
        method: 'POST',
        body: { reasonVi },
      });
      notify('Đã từ chối khai báo tiền mặt chưa nhận tiền.', 'warning');
      setSelectedBillForCash(null);
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyVietQrManual = async (e) => {
    e.preventDefault();
    if (!selectedTransferForVerify) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/payments/vietqr/${selectedTransferForVerify.id}/verify`, {
        method: 'POST',
        body: {
          verifiedAmountVnd: Math.trunc(Number(verifiedBankAmountInput)),
          externalBankTxnId: externalBankTxnIdInput,
          verificationNote: bankVerifyNoteInput,
          overpaymentResolution,
        },
      });
      notify(
        `Đã xác thực chuyển khoản VietQR cho hóa đơn ${res.bill.billCode} (${
          BILL_STATUS_LABELS_VI[res.bill.status]
        })!`,
        'success'
      );
      setSelectedTransferForVerify(null);
      setExternalBankTxnIdInput('');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueRefund = async (e) => {
    e.preventDefault();
    if (!selectedBillForRefund) return;
    setBusy(true);
    try {
      await apiRequest('/payments/refund', {
        method: 'POST',
        body: {
          billId: selectedBillForRefund.id,
          refundAmountVnd: Math.trunc(Number(refundAmountInput)),
          paymentChannel: refundChannelInput,
          reasonVi: refundReasonInput,
        },
      });
      notify(`Đã ghi nhận bút toán hoàn tiền cho hóa đơn ${selectedBillForRefund.billCode}!`, 'success');
      setSelectedBillForRefund(null);
      setRefundReasonInput('');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMenuAvailability = async (itemId, newStatus) => {
    setBusy(true);
    try {
      await apiRequest(`/menu/items/${itemId}/availability`, {
        method: 'PATCH',
        body: {
          availabilityStatus: newStatus,
          reasonNote: `Cập nhật sang ${MENU_AVAILABILITY_LABELS_VI[newStatus]}`,
        },
      });
      notify(`Đã cập nhật trạng thái món sang: ${MENU_AVAILABILITY_LABELS_VI[newStatus]}`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMenuItem = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/menu/items', {
        method: 'POST',
        body: {
          nameVi: newMenuName,
          categoryId: newMenuCategory,
          priceVnd: Math.trunc(Number(newMenuPrice)),
          descriptionVi: newMenuDesc || 'Món ngon đặc trưng chế biến trong ngày',
        },
      });
      setNewMenuName('');
      setNewMenuDesc('');
      notify('Đã thêm món mới vào thực đơn trên Supabase!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTable = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/tables', {
        method: 'POST',
        body: {
          tableCode: newTableCode,
          tableNameVi: newTableName || `Bàn ${newTableCode.toUpperCase()}`,
          areaNameVi: newTableArea,
          seatCapacity: Number(newTableSeats) || 4,
        },
      });
      setNewTableCode('');
      setNewTableName('');
      notify(`Đã tạo bàn ${res.table.tableCode} kèm mã QR bảo mật mới trên Supabase!`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateQrToken = async (tableId) => {
    setBusy(true);
    try {
      await apiRequest(`/tables/${tableId}/regenerate-qr`, {
        method: 'PATCH',
      });
      notify('Đã xoay khóa bảo mật và tạo lại mã QR mới cho bàn!', 'success');
      setQrModalTable(null);
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectBankTransfer = async (transferId) => {
    const reasonVi = window.prompt(
      'Nhập lý do từ chối xác nhận chuyển khoản VietQR:',
      'Kiểm tra tài khoản ngân hàng của quán chưa nhận được khoản chuyển này'
    );
    if (!reasonVi) return;
    setBusy(true);
    try {
      await apiRequest(`/payments/vietqr/${transferId}/reject`, {
        method: 'POST',
        body: { reasonVi },
      });
      notify('Đã từ chối yêu cầu xác nhận chuyển khoản chưa vào tài khoản.', 'warning');
      setSelectedTransferForVerify(null);
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyBillDiscount = async (bill) => {
    const rawAmt = window.prompt(
      `Nhập số tiền giảm giá (VND) cho hóa đơn ${bill.billCode} (Tạm tính ${formatVnd(bill.subtotalVnd)}):`,
      String(bill.discountVnd || 20000)
    );
    if (rawAmt === null) return;
    const discountVnd = Math.trunc(Number(rawAmt));
    const discountReason =
      discountVnd > 0
        ? window.prompt('Nhập lý do giảm giá hóa đơn (Bắt buộc lưu kiểm toán):', 'Ưu đãi khách hàng thân thiết')
        : 'Xóa giảm giá';
    if (discountVnd > 0 && !discountReason) return;

    setBusy(true);
    try {
      await apiRequest(`/bills/${bill.id}/discount`, {
        method: 'POST',
        body: { discountVnd, discountReason },
      });
      notify(`Đã cập nhật giảm giá ${formatVnd(discountVnd)} cho hóa đơn ${bill.billCode}!`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordCashMovement = async (e) => {
    e.preventDefault();
    if (!shiftsData.activeShift) return;
    setBusy(true);
    try {
      await apiRequest(`/shifts/${shiftsData.activeShift.id}/cash-movements`, {
        method: 'POST',
        body: {
          movementType: movementTypeInput,
          amountVnd: Math.trunc(Number(movementAmountInput)),
          reasonVi: movementReasonInput,
        },
      });
      setMovementAmountInput('');
      setMovementReasonInput('');
      notify('Đã ghi nhận phiếu thu/chi tiền mặt tại két!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // BƯỚC 3: ĐỐI SOÁT KÉT TIỀN CUỐI CA
  const handleReconcileShift = async (e) => {
    e.preventDefault();
    if (!shiftsData.activeShift) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/shifts/${shiftsData.activeShift.id}/reconcile`, {
        method: 'POST',
        body: {
          actualCountedCashVnd: Math.trunc(Number(actualCountedCashInput)),
          cashierExplanation: cashierReconExplanation,
          managerReviewNote: managerReconNote,
        },
      });
      const diff = res.reconciliation.cashDiscrepancyVnd;
      notify(
        diff === 0
          ? 'Đối soát cuối ca KHỚP QUỸ 100% (Chênh lệch 0 ₫). Đã đóng và khóa sổ ca!'
          : `Đã ghi nhận đối soát cuối ca với chênh lệch ${formatVnd(diff)}. Trạng thái: ${
              SHIFT_STATUS_LABELS_VI[res.shift.status]
            }`,
        diff === 0 ? 'success' : 'warning'
      );
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenNewShift = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/shifts/open', {
        method: 'POST',
        body: {
          shiftNameVi: newShiftName,
          openingCashBalanceVnd: Math.trunc(Number(newShiftOpeningCash)),
          cashierNote: 'Mở ca làm việc mới',
        },
      });
      notify('Đã mở ca làm việc mới thành công!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveShiftDiscrepancy = async (shiftId) => {
    const note = window.prompt(
      'Nhập nhận xét phê duyệt của Quản lý/Chủ quán để đóng ca có chênh lệch:',
      'Đã kiểm tra biên bản giải trình của thu ngân và đồng ý khóa sổ ca'
    );
    if (!note) return;
    setBusy(true);
    try {
      await apiRequest(`/shifts/${shiftId}/approve-discrepancy`, {
        method: 'POST',
        body: { managerApprovalNote: note },
      });
      notify('Đã phê duyệt và khóa sổ ca làm việc!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateBankAccount = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/settings/bank-account', {
        method: 'PUT',
        body: {
          bankBin: bankBinInput,
          accountNumber: bankAccNumberInput,
          accountHolderName: bankHolderInput,
          ownerPassword: ownerPasswordInput,
        },
      });
      setOwnerPasswordInput('');
      notify('Đã cập nhật tài khoản ngân hàng nhận VietQR kèm chữ ký bảo mật HMAC!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndConnectSupabase = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/settings/supabase', {
        method: 'POST',
        body: {
          databaseUrl: supabaseDbUrlInput,
          directUrl: supabaseDirectUrlInput || supabaseDbUrlInput,
        },
      });
      setSupabaseTestStatus(res);
      notify(res.message, res.supabaseConnected ? 'success' : 'warning');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const navItems = [
    ...(isManagerOrOwner
      ? [{ id: 'OVERVIEW', label: 'Tổng quan & Tài chính', icon: LayoutDashboard }]
      : []),
    { id: 'TABLES', label: 'Sơ đồ Bàn & Mã QR', icon: QrCode },
    ...(user.roleCode !== ROLES.KITCHEN_STAFF
      ? [{ id: 'PAYMENTS', label: 'Thu ngân & Thanh toán', icon: Banknote }]
      : []),
    { id: 'KITCHEN', label: 'Màn hình Bếp (KDS)', icon: ChefHat },
    { id: 'MENU', label: 'Thực đơn & Tình trạng món', icon: UtensilsCrossed },
    ...(user.roleCode !== ROLES.KITCHEN_STAFF
      ? [{ id: 'SHIFTS', label: 'Ca & Đối soát Két tiền', icon: Vault }]
      : []),
    ...(isManagerOrOwner
      ? [{ id: 'ADMIN', label: 'Nhật ký Audit & Ngân hàng', icon: ShieldAlert }]
      : []),
  ];

  const activeShift = shiftsData.activeShift;
  const metrics = dashboardData?.metrics;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {/* Toast thông báo */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl shadow-xl text-xs font-bold max-w-md flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-red-600 text-white'
              : toast.type === 'warning'
              ? 'bg-amber-600 text-white'
              : 'bg-emerald-600 text-white'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Navigation Bar */}
      <header className="bg-slate-900 text-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-600 flex items-center justify-center font-extrabold text-white">
            QR
          </div>
          <div>
            <div className="font-extrabold text-sm tracking-tight flex items-center gap-2">
              <span>QR SMART RESTAURANT — QUẢN TRỊ & ĐỐI SOÁT</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
                {ROLE_LABELS_VI[user.roleCode]}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-3">
              <span>Nhân sự: <strong>{user.fullName}</strong> ({user.username})</span>
              {activeShift ? (
                <span className="text-emerald-400">
                  • Ca đang mở: <strong>{activeShift.shiftCode}</strong> (Két lý thuyết:{' '}
                  <strong>{formatVnd(activeShift.expectedClosingCashVnd)}</strong>)
                </span>
              ) : (
                <span className="text-red-400 font-semibold">• Chưa có ca làm việc đang mở</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/m/table/A01?k=qrtok_a01_8f9e2d1c"
            target="_blank"
            className="px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Mở Web Khách Quét QR (Bàn A01)
          </Link>
          <button
            onClick={loadAllData}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Làm mới dữ liệu"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setStoredStaffAuth(null, null);
              onLogout();
            }}
            className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 text-xs font-semibold flex items-center gap-1"
          >
            <LogOut className="w-3.5 h-3.5" />
            Đăng xuất
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="bg-white border-b border-slate-200 px-6 flex gap-1 overflow-x-auto sticky top-0 z-20 shadow-2xs">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveSection(item.id)}
              className={`px-4 py-3 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap transition ${
                isActive
                  ? 'border-amber-600 text-amber-700 bg-amber-50/50'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
        {/* ====================================================================
            PHÂN HỆ 1: TỔNG QUAN & TÀI CHÍNH CHỦ QUÁN (OWNER FINANCIAL DASHBOARD)
           ==================================================================== */}
        {activeSection === 'OVERVIEW' && metrics && (
          <div className="space-y-6">
            {/* 5 Chỉ số tài chính tách biệt chuẩn kế toán */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
                <div className="text-xs font-semibold text-slate-500">
                  1. Doanh thu bán hàng ròng
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {formatVnd(metrics.netSalesRevenueVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Gộp: {formatVnd(metrics.grossSalesRevenueVnd)} • Hoàn: {formatVnd(metrics.totalRefundedVnd)}
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
                <div className="text-xs font-semibold text-emerald-700">
                  2. Tiền mặt thực thu (Đã xác nhận)
                </div>
                <div className="text-xl font-extrabold text-emerald-700 mt-1">
                  {formatVnd(metrics.confirmedNetCashCollectedVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Khách đưa: {formatVnd(metrics.totalGrossCashTenderedVnd)} • Thối:{' '}
                  {formatVnd(metrics.totalCashChangeReturnedVnd)}
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-blue-200 shadow-2xs">
                <div className="text-xs font-semibold text-blue-700">
                  3. Chuyển khoản VietQR đã xác thực
                </div>
                <div className="text-xl font-extrabold text-blue-700 mt-1">
                  {formatVnd(metrics.verifiedBankReceiptsVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Tổng thực thu (TM + CK): {formatVnd(metrics.totalCollectedPaymentsVnd)}
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
                <div className="text-xs font-semibold text-amber-700">
                  4. Số dư tiền mặt lý thuyết tại két
                </div>
                <div className="text-xl font-extrabold text-amber-700 mt-1">
                  {formatVnd(metrics.currentDrawerExpectedCashVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Thiếu lũy kế: <span className="text-red-600 font-bold">{formatVnd(metrics.totalCashShortageVnd)}</span>{' '}
                  • Thừa: <span className="text-emerald-600 font-bold">{formatVnd(metrics.totalCashOverageVnd)}</span>
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-red-200 shadow-2xs">
                <div className="text-xs font-semibold text-red-700">
                  5. Hóa đơn chờ thu (Chưa thanh toán)
                </div>
                <div className="text-xl font-extrabold text-red-600 mt-1">
                  {formatVnd(metrics.totalOutstandingBillsVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Bàn đang có khách: {metrics.activeTablesCount}/{metrics.totalTablesCount} • Đơn bếp:{' '}
                  {metrics.openOrdersCount}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Cảnh báo Ngoại lệ Tài chính & Chênh lệch */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Cảnh báo Ngoại lệ Tài chính & Chênh lệch ({dashboardData.financialExceptions.length})
                </h3>
                {dashboardData.financialExceptions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Chưa phát hiện chênh lệch khai báo hoặc lệch két tiền nào.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-80 overflow-y-auto">
                    {dashboardData.financialExceptions.map((ex) => (
                      <div
                        key={ex.id}
                        className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-bold text-amber-950">
                          <span>{ex.titleVi}</span>
                          <span className={ex.amountVnd < 0 ? 'text-red-600' : 'text-amber-700'}>
                            {formatVnd(ex.amountVnd)}
                          </span>
                        </div>
                        <p className="text-slate-700">{ex.detailVi}</p>
                        <div className="text-[10px] text-slate-400">
                          {new Date(ex.occurredAt).toLocaleString('vi-VN')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Doanh thu theo món ăn */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                <h3 className="font-extrabold text-slate-900 text-sm">
                  Doanh thu theo món ăn bán chạy
                </h3>
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {dashboardData.revenueByMenuItem.map((item) => (
                    <div
                      key={item.menuItemId}
                      className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{item.nameVi}</div>
                        <div className="text-[11px] text-slate-500">
                          Số lượng đã bán: <strong>{item.quantitySold} phần</strong>
                        </div>
                      </div>
                      <div className="font-extrabold text-amber-700">
                        {formatVnd(item.revenueVnd)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Hiệu suất & Đối soát theo Nhân viên */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                <h3 className="font-extrabold text-slate-900 text-sm">
                  Thống kê Thu tiền & Chênh lệch theo Nhân viên
                </h3>
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {dashboardData.revenueByEmployee.map((emp) => (
                    <div
                      key={emp.userId}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>{emp.fullName}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                          {ROLE_LABELS_VI[emp.roleCode]}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Tiền mặt thực thu:</span>
                        <span className="font-bold text-emerald-700">
                          {formatVnd(emp.cashCollectedVnd)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Xác thực VietQR:</span>
                        <span className="font-bold text-blue-700">
                          {formatVnd(emp.bankVerifiedVnd)}
                        </span>
                      </div>
                      {emp.declarationMismatchCount > 0 && (
                        <div className="text-red-600 font-semibold text-[11px]">
                          ⚠ Số lần lệch khai báo khách đưa: {emp.declarationMismatchCount} lần
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Sổ cái tài chính bất biến (Append-only Financial Ledger) */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
              <h3 className="font-extrabold text-slate-900 text-sm">
                Sổ Cái Tài Chính Bất Biến (Append-Only Financial Ledger)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="p-2.5">Mã bút toán</th>
                      <th className="p-2.5">Thời gian</th>
                      <th className="p-2.5">Tài khoản kế toán</th>
                      <th className="p-2.5">Loại nghiệp vụ</th>
                      <th className="p-2.5">Diễn giải</th>
                      <th className="p-2.5 text-right">Số tiền (VND)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboardData.recentLedgerEntries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-4 text-center text-slate-500">
                          Chưa có bút toán phát sinh trong sổ cái.
                        </td>
                      </tr>
                    ) : (
                      dashboardData.recentLedgerEntries.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-50">
                          <td className="p-2.5 font-mono font-bold">{entry.entryCode}</td>
                          <td className="p-2.5 text-slate-500">
                            {new Date(entry.occurredAt).toLocaleTimeString('vi-VN')}
                          </td>
                          <td className="p-2.5 font-semibold">{entry.accountBucket}</td>
                          <td className="p-2.5">{entry.entryType}</td>
                          <td className="p-2.5 text-slate-700">{entry.descriptionVi}</td>
                          <td
                            className={`p-2.5 text-right font-extrabold ${
                              entry.amountSignedVnd < 0 ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {entry.amountSignedVnd > 0 ? '+' : ''}
                            {formatVnd(entry.amountSignedVnd)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 2: SƠ ĐỒ BÀN, PHIÊN PHỤC VỤ & IN MÃ QR (TABLE & QR MANAGEMENT)
           ==================================================================== */}
        {activeSection === 'TABLES' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Sơ Đồ Bàn Ăn, Quản Lý Phiên Phục Vụ & In Mã QR Bàn ({tables.length} Bàn)
                </h2>
                <p className="text-xs text-slate-500">
                  Mỗi bàn có mã QR cố định kèm khóa bảo mật riêng, tách biệt hoàn toàn với từng Phiên phục vụ (TableSession) của khách.
                </p>
              </div>

              {isManagerOrOwner && (
                <form onSubmit={handleCreateTable} className="flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="text"
                    placeholder="Mã bàn (VD: A06)"
                    value={newTableCode}
                    onChange={(e) => setNewTableCode(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold w-32"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Khu vực (VD: Sân vườn)"
                    value={newTableArea}
                    onChange={(e) => setNewTableArea(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 w-44"
                  />
                  <input
                    type="number"
                    min="1"
                    max="30"
                    placeholder="Số ghế"
                    value={newTableSeats}
                    onChange={(e) => setNewTableSeats(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 w-20"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm Bàn & Sinh QR
                  </button>
                </form>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {tables.map((t) => {
                const isOccupied = t.status !== 'IDLE';
                const sess = t.activeSession;
                const bill = t.activeBill;

                return (
                  <div
                    key={t.id}
                    className={`bg-white rounded-2xl p-4 border-2 shadow-2xs flex flex-col justify-between space-y-3 ${
                      t.pendingCashDeclaration || t.pendingBankTransfer
                        ? 'border-amber-500 bg-amber-50/20'
                        : isOccupied
                        ? 'border-emerald-500'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-lg font-extrabold text-slate-900">
                            {t.tableNameVi}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {t.areaNameVi} • {t.seatCapacity} ghế
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            isOccupied
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {TABLE_STATUS_LABELS_VI[t.status] || t.status}
                        </span>
                      </div>

                      {sess ? (
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-slate-500">Phiên đang mở:</span>
                            <span className="font-bold text-slate-800">{sess.sessionCode}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-500">Trạng thái:</span>
                            <span className="font-semibold text-amber-700">
                              {SESSION_STATUS_LABELS_VI[sess.status] || sess.status}
                            </span>
                          </div>
                          {bill && (
                            <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                              <span>Tạm tính ({bill.billCode}):</span>
                              <span className="text-amber-700">{formatVnd(bill.balanceDueVnd)}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-slate-50 text-xs text-slate-400 text-center">
                          Bàn đang trống — Sẵn sàng đón khách mới
                        </div>
                      )}

                      {t.pendingCashDeclaration && (
                        <div className="p-2.5 rounded-xl bg-amber-100 border border-amber-300 text-xs text-amber-950 font-semibold">
                          💵 Khách khai báo đưa:{' '}
                          <strong>{formatVnd(t.pendingCashDeclaration.declaredCashTenderedVnd)}</strong>{' '}
                          (Thối: {formatVnd(t.pendingCashDeclaration.expectedChangeVnd)})
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      {sess?.status === SESSION_STATUS.PENDING_ACTIVATION && (
                        <button
                          onClick={() => handleActivateSession(sess.id)}
                          disabled={busy}
                          className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                        >
                          ✓ Xác nhận bàn có khách thực tế
                        </button>
                      )}

                      {bill && bill.balanceDueVnd > 0 && (
                        <button
                          onClick={() => {
                            setActiveSection('PAYMENTS');
                            openStep2CashModal(t);
                          }}
                          className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
                        >
                          Thu tiền bàn {t.tableCode} ({formatVnd(bill.balanceDueVnd)})
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          onClick={() => setQrModalTable(t)}
                          className="py-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          In Mã QR
                        </button>
                        <Link
                          to={`/m/table/${t.tableCode}?k=${t.qrSecretToken}`}
                          target="_blank"
                          className="py-1.5 px-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold text-xs flex items-center justify-center gap-1"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          Mở QR Khách
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 3: THU NGÂN & XÁC NHẬN THANH TOÁN (STEP 2 CASH & VIETQR)
           ==================================================================== */}
        {activeSection === 'PAYMENTS' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* CỘT TRÁI: DANH SÁCH HÓA ĐƠN ĐANG CHỜ THU TIỀN */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-4">
                <h2 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-amber-600" />
                  Hóa đơn đang mở & Yêu cầu thanh toán tại bàn
                </h2>

                {tables.filter((t) => t.activeBill && t.activeBill.balanceDueVnd > 0).length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    Hiện không có bàn nào còn số dư chờ thanh toán.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {tables
                      .filter((t) => t.activeBill && t.activeBill.balanceDueVnd > 0)
                      .map((t) => {
                        const bill = t.activeBill;
                        const decl = t.pendingCashDeclaration;
                        const bt = t.pendingBankTransfer;

                        return (
                          <div
                            key={bill.id}
                            className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                          >
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="font-extrabold text-slate-900 text-sm">
                                  {t.tableNameVi} — Hóa đơn {bill.billCode}
                                </span>
                                <div className="text-xs text-slate-500">
                                  Trạng thái: {BILL_STATUS_LABELS_VI[bill.status]}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="text-xs text-slate-500">Cần thu</div>
                                <div className="text-base font-extrabold text-amber-700">
                                  {formatVnd(bill.balanceDueVnd)}
                                </div>
                              </div>
                            </div>

                            {decl && (
                              <div className="p-3 rounded-lg bg-amber-100/80 border border-amber-300 text-xs space-y-1">
                                <div className="font-bold text-amber-950">
                                  [Bước 1] Khách đã khai báo tiền mặt ({decl.declarationCode}):
                                </div>
                                <div className="flex justify-between">
                                  <span>Số tiền khách khai báo đưa:</span>
                                  <span className="font-extrabold text-amber-900">
                                    {formatVnd(decl.declaredCashTenderedVnd)}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span>Tiền thừa dự kiến cần thối:</span>
                                  <span className="font-bold text-emerald-800">
                                    {formatVnd(decl.expectedChangeVnd)}
                                  </span>
                                </div>
                              </div>
                            )}

                            {bt && (
                              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs space-y-1">
                                <div className="font-bold text-blue-950">
                                  Khách đang thanh toán VietQR ({bt.transferCode}):
                                </div>
                                <div>
                                  Nội dung CK: <strong>{bt.paymentReference}</strong> • Số tiền:{' '}
                                  <strong>{formatVnd(bt.expectedAmountVnd)}</strong>
                                </div>
                                <div className="text-blue-700 font-semibold">
                                  {BANK_TRANSFER_STATUS_LABELS_VI[bt.status]}
                                </div>
                              </div>
                            )}

                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                onClick={() => openStep2CashModal(t)}
                                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
                              >
                                [Bước 2] Xác nhận thu Tiền mặt
                              </button>

                              {bt && isManagerOrOwner && (
                                <button
                                  onClick={() => {
                                    setSelectedTransferForVerify(bt);
                                    setVerifiedBankAmountInput(String(bt.expectedAmountVnd));
                                    setExternalBankTxnIdInput(`VCB${Date.now().toString().slice(-6)}`);
                                  }}
                                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs"
                                >
                                  Xác thực tiền vào TK Ngân hàng
                                </button>
                              )}

                              {isManagerOrOwner && (
                                <button
                                  onClick={() => handleApplyBillDiscount(bill)}
                                  className="px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs"
                                >
                                  Giảm giá
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* CỘT PHẢI: FORM BƯỚC 2 XÁC NHẬN THU TIỀN MẶT HOẶC XÁC THỰC VIETQR */}
              <div className="space-y-6">
                {selectedBillForCash && (
                  <form
                    onSubmit={handleConfirmStaffCash}
                    className="bg-white rounded-2xl p-5 border-2 border-amber-500 shadow-md space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="font-extrabold text-slate-900 text-sm">
                          BƯỚC 2: Nhân Viên Xác Nhận Thực Thu Tiền Mặt
                        </h3>
                        <p className="text-xs text-slate-500">
                          Bàn {selectedBillForCash.tableCode} • Hóa đơn{' '}
                          {selectedBillForCash.bill.billCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedBillForCash(null)}
                        className="text-xs text-slate-400 hover:text-slate-700"
                      >
                        Đóng
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                      <div>
                        <div className="text-slate-500">Số tiền hóa đơn cần thu:</div>
                        <div className="text-base font-extrabold text-slate-900">
                          {formatVnd(selectedBillForCash.bill.balanceDueVnd)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Khách khai báo đưa (Bước 1):</div>
                        <div className="text-base font-extrabold text-amber-700">
                          {selectedBillForCash.declaration
                            ? formatVnd(selectedBillForCash.declaration.declaredCashTenderedVnd)
                            : 'Khách chưa khai trên máy'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Số tiền mặt thực nhận (VND):
                        </label>
                        <input
                          type="number"
                          step="1000"
                          value={cashReceivedInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCashReceivedInput(val);
                            const num = Math.trunc(Number(val)) || 0;
                            const due = selectedBillForCash.bill.balanceDueVnd;
                            if (num >= due) {
                              setCashChangeInput(String(num - due));
                            }
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-sm"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Tiền thừa đã thối lại khách (VND):
                        </label>
                        <input
                          type="number"
                          step="1000"
                          value={cashChangeInput}
                          onChange={(e) => setCashChangeInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-sm"
                          required
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
                      <span className="font-bold text-emerald-900">
                        Tiền mặt thực thu vào hóa đơn & két (Thực nhận - Tiền thối):
                      </span>
                      <span className="text-base font-extrabold text-emerald-700">
                        {formatVnd(
                          (Math.trunc(Number(cashReceivedInput)) || 0) -
                            (Math.trunc(Number(cashChangeInput)) || 0)
                        )}
                      </span>
                    </div>

                    {/* Tự động phát hiện chênh lệch với khai báo Bước 1 của khách */}
                    {selectedBillForCash.declaration &&
                      Math.trunc(Number(cashReceivedInput)) !==
                        selectedBillForCash.declaration.declaredCashTenderedVnd && (
                        <div className="p-3.5 rounded-xl bg-red-50 border-2 border-red-300 space-y-2.5 text-xs">
                          <div className="font-extrabold text-red-800 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            PHÁT HIỆN CHÊNH LỆCH VỚI KHAI BÁO CỦA KHÁCH!
                          </div>
                          <p className="text-red-700">
                            Khách khai báo đưa{' '}
                            <strong>
                              {formatVnd(selectedBillForCash.declaration.declaredCashTenderedVnd)}
                            </strong>{' '}
                            nhưng bạn nhập thực nhận{' '}
                            <strong>{formatVnd(Math.trunc(Number(cashReceivedInput)))}</strong>. Bản
                            khai báo gốc của khách sẽ được giữ nguyên trong lịch sử kiểm toán. Vui
                            lòng chọn lý do giải trình:
                          </p>
                          <select
                            value={discrepancyReasonCode}
                            onChange={(e) => setDiscrepancyReasonCode(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-red-300 bg-white font-semibold"
                          >
                            {Object.entries(CASH_DISCREPANCY_REASONS).map(([code, label]) => (
                              <option key={code} value={code}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Nhập giải trình chi tiết (Bắt buộc ít nhất 5 ký tự)..."
                            value={discrepancyExplanation}
                            onChange={(e) => setDiscrepancyExplanation(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-red-300 bg-white"
                            required
                          />
                        </div>
                      )}

                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm"
                      >
                        ✓ Xác nhận đã nhận tiền & Hoàn tất hóa đơn
                      </button>
                      {selectedBillForCash.declaration && (
                        <button
                          type="button"
                          onClick={() =>
                            handleRejectCashDeclaration(selectedBillForCash.declaration.id)
                          }
                          disabled={busy}
                          className="px-3 py-2.5 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 font-bold text-xs"
                        >
                          Từ chối (Chưa nhận tiền)
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {/* FORM XÁC THỰC CHUYỂN KHOẢN VIETQR THỦ CÔNG (CHỐNG ẢNH CHỤP MÀN HÌNH GIẢ) */}
                {selectedTransferForVerify && (
                  <form
                    onSubmit={handleVerifyVietQrManual}
                    className="bg-white rounded-2xl p-5 border-2 border-blue-500 shadow-md space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <h3 className="font-extrabold text-slate-900 text-sm">
                        Xác Thực Tiền Chuyển Khoản VietQR Vào Tài Khoản Quán
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSelectedTransferForVerify(null)}
                        className="text-xs text-slate-400"
                      >
                        Đóng
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold">
                      ⚠ CẢNH BÁO BẢO MẬT: Tuyệt đối KHÔNG xác nhận dựa trên ảnh chụp màn hình điện
                      thoại của khách. Chỉ xác nhận sau khi kiểm tra biến động số dư thực tế trên tài
                      khoản ngân hàng của nhà hàng!
                    </div>

                    <div className="text-xs space-y-1 bg-slate-50 p-3 rounded-xl">
                      <div>
                        Nội dung yêu cầu: <strong>{selectedTransferForVerify.paymentReference}</strong>
                      </div>
                      <div>
                        Số tiền cần thu: <strong>{formatVnd(selectedTransferForVerify.expectedAmountVnd)}</strong>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Số tiền thực nhận trên App Ngân hàng (VND):
                        </label>
                        <input
                          type="number"
                          value={verifiedBankAmountInput}
                          onChange={(e) => setVerifiedBankAmountInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-sm"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Mã tham chiếu giao dịch Ngân hàng:
                        </label>
                        <input
                          type="text"
                          value={externalBankTxnIdInput}
                          onChange={(e) => setExternalBankTxnIdInput(e.target.value)}
                          placeholder="VD: FT263289102"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                          required
                        />
                      </div>
                    </div>

                    {Math.trunc(Number(verifiedBankAmountInput)) >
                      selectedTransferForVerify.expectedAmountVnd && (
                      <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1.5">
                        <div className="font-bold text-blue-900">
                          Khách chuyển khoản thừa{' '}
                          {formatVnd(
                            Math.trunc(Number(verifiedBankAmountInput)) -
                              selectedTransferForVerify.expectedAmountVnd
                          )}
                          . Chọn phương thức xử lý tiền thừa:
                        </div>
                        <select
                          value={overpaymentResolution}
                          onChange={(e) => setOverpaymentResolution(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-blue-300 bg-white font-semibold"
                        >
                          <option value="RETURN_CASH_FROM_DRAWER">
                            Trả lại tiền thừa bằng tiền mặt từ két (Tự động trừ két tiền ca này)
                          </option>
                          <option value="KEEP_AS_TIP_OR_CREDIT">
                            Ghi nhận tiền Tip / Chờ Chủ quán hoàn chuyển khoản sau
                          </option>
                        </select>
                      </div>
                    )}

                    <input
                      type="text"
                      placeholder="Ghi chú đối chiếu ngân hàng..."
                      value={bankVerifyNoteInput}
                      onChange={(e) => setBankVerifyNoteInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />

                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs"
                      >
                        ✓ Xác nhận tiền đã vào tài khoản nhà hàng
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRejectBankTransfer(selectedTransferForVerify.id)}
                        disabled={busy}
                        className="px-3 py-2.5 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 font-bold text-xs"
                      >
                        Từ chối (Chưa nhận tiền)
                      </button>
                    </div>
                  </form>
                )}

                {/* LỊCH SỬ XÁC NHẬN THU TIỀN & HOÀN TIỀN */}
                {isManagerOrOwner && dashboardData && (
                  <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                    <h3 className="font-extrabold text-slate-900 text-sm">
                      Hóa đơn đã thanh toán & Nghiệp vụ Hoàn tiền (Refund)
                    </h3>
                    {dashboardData.settledBills.length === 0 ? (
                      <p className="text-xs text-slate-500">Chưa có hóa đơn đã tất toán.</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {dashboardData.settledBills.map((b) => (
                          <div
                            key={b.id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900">
                                {b.billCode} (Bàn {b.tableCode}) — Đã thu: {formatVnd(b.paidAmountVnd)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Trạng thái: {BILL_STATUS_LABELS_VI[b.status]}
                                {b.refundedAmountVnd > 0 &&
                                  ` • Đã hoàn: ${formatVnd(b.refundedAmountVnd)}`}
                              </div>
                            </div>
                            {b.paidAmountVnd > (b.refundedAmountVnd || 0) && (
                              <button
                                onClick={() => {
                                  setSelectedBillForRefund(b);
                                  setRefundAmountInput(
                                    String(b.paidAmountVnd - (b.refundedAmountVnd || 0))
                                  );
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold"
                              >
                                Hoàn tiền
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedBillForRefund && (
                      <form
                        onSubmit={handleIssueRefund}
                        className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-2.5 text-xs mt-3"
                      >
                        <div className="font-bold text-red-900">
                          Hoàn tiền sau thanh toán cho hóa đơn {selectedBillForRefund.billCode}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            value={refundAmountInput}
                            onChange={(e) => setRefundAmountInput(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-red-300 bg-white font-bold"
                            placeholder="Số tiền hoàn"
                            required
                          />
                          <select
                            value={refundChannelInput}
                            onChange={(e) => setRefundChannelInput(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-red-300 bg-white font-semibold"
                          >
                            <option value="CASH">Chi tiền mặt tại két ca hiện tại</option>
                            <option value="VIETQR">Chuyển khoản hoàn tiền</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          value={refundReasonInput}
                          onChange={(e) => setRefundReasonInput(e.target.value)}
                          placeholder="Nhập lý do hoàn tiền (Bắt buộc)..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-red-300 bg-white"
                          required
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold"
                          >
                            Xác nhận hoàn tiền
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedBillForRefund(null)}
                            className="px-3 py-1.5 rounded-lg bg-white text-slate-600"
                          >
                            Hủy
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 4: MÀN HÌNH BẾP CHẾ BIẾN (KITCHEN DISPLAY SYSTEM - KDS)
           ==================================================================== */}
        {activeSection === 'KITCHEN' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Màn Hình Điều Phối Bếp Thời Gian Thực (Kitchen Display System)
                </h2>
                <p className="text-xs text-slate-500">
                  Tiếp nhận đơn gọi món tại bàn, cập nhật tiến độ nấu và báo hết nguyên liệu tức thì.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {orders.map((ord) => (
                <div
                  key={ord.id}
                  className={`bg-white rounded-2xl p-4 border-2 shadow-2xs flex flex-col justify-between space-y-3 ${
                    ord.status === ORDER_STATUS.SUBMITTED
                      ? 'border-red-500'
                      : ord.status === ORDER_STATUS.PREPARING
                      ? 'border-amber-500'
                      : ord.status === ORDER_STATUS.READY
                      ? 'border-emerald-500'
                      : 'border-slate-200 opacity-75'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div>
                        <span className="text-base font-extrabold text-slate-900">
                          Bàn {ord.tableCode}
                        </span>
                        <span className="ml-2 text-xs font-bold text-amber-700">
                          Đợt #{ord.batchNumber} ({ord.orderCode})
                        </span>
                        <div className="text-[11px] text-slate-400">
                          Gửi lúc {new Date(ord.submittedAt).toLocaleTimeString('vi-VN')}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-800">
                        {ORDER_STATUS_LABELS_VI[ord.status]}
                      </span>
                    </div>

                    {ord.noteVi && (
                      <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                        Ghi chú bàn: {ord.noteVi}
                      </div>
                    )}

                    <div className="space-y-2">
                      {ord.items.map((item) => (
                        <div
                          key={item.id}
                          className="p-2 rounded-xl bg-slate-50 border border-slate-100 flex items-start justify-between gap-2 text-xs"
                        >
                          <div>
                            <div
                              className={`font-bold ${
                                item.status === ORDER_STATUS.CANCELLED
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-900'
                              }`}
                            >
                              {item.quantity}x {item.itemNameViSnapshot}
                            </div>
                            {item.specialNoteVi && (
                              <div className="text-[11px] text-amber-700 font-medium">
                                Lưu ý: {item.specialNoteVi}
                              </div>
                            )}
                          </div>
                          {item.status !== ORDER_STATUS.CANCELLED &&
                            ord.status !== ORDER_STATUS.SERVED && (
                              <button
                                onClick={() =>
                                  handleCancelOrderItem(item.id, item.itemNameViSnapshot, true)
                                }
                                className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-bold shrink-0"
                                title="Báo hết món này và tự động trừ khỏi hóa đơn khách"
                              >
                                Báo hết món
                              </button>
                            )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Nút chuyển trạng thái nhanh cho Bếp & Phục vụ */}
                  {ord.status !== ORDER_STATUS.CANCELLED && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                      {ord.status === ORDER_STATUS.SUBMITTED && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.ACCEPTED)}
                          className="flex-1 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs"
                        >
                          Bếp nhận đơn
                        </button>
                      )}
                      {[ORDER_STATUS.SUBMITTED, ORDER_STATUS.ACCEPTED].includes(ord.status) && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.PREPARING)}
                          className="flex-1 py-2 rounded-xl bg-amber-600 text-white font-bold text-xs"
                        >
                          Bắt đầu chế biến
                        </button>
                      )}
                      {ord.status === ORDER_STATUS.PREPARING && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.READY)}
                          className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs"
                        >
                          ✓ Món đã xong (Chờ bưng)
                        </button>
                      )}
                      {ord.status === ORDER_STATUS.READY && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.SERVED)}
                          className="flex-1 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs"
                        >
                          Đã phục vụ lên bàn
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 5: QUẢN LÝ THỰC ĐƠN & TÌNH TRẠNG MÓN (MENU AVAILABILITY)
           ==================================================================== */}
        {activeSection === 'MENU' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-4">
              <h2 className="font-extrabold text-slate-900 text-sm">
                Danh mục Thực đơn & Kiểm soát Tình trạng Món Thời gian thực ({menuAdmin.items.length} món)
              </h2>

              <div className="space-y-2.5">
                {menuAdmin.items.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={item.imageUrl}
                        alt={item.nameVi}
                        className="w-12 h-12 rounded-lg object-cover bg-slate-200"
                      />
                      <div>
                        <div className="font-bold text-slate-900 text-xs">
                          {item.nameVi}{' '}
                          <span className="text-slate-400 font-mono">({item.sku})</span>
                        </div>
                        <div className="text-xs font-extrabold text-amber-700">
                          {formatVnd(item.priceVnd)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {[
                        MENU_AVAILABILITY.AVAILABLE,
                        MENU_AVAILABILITY.TEMP_UNAVAILABLE,
                        MENU_AVAILABILITY.DISCONTINUED,
                      ].map((st) => (
                        <button
                          key={st}
                          onClick={() => handleToggleMenuAvailability(item.id, st)}
                          disabled={busy || item.availabilityStatus === st}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                            item.availabilityStatus === st
                              ? st === MENU_AVAILABILITY.AVAILABLE
                                ? 'bg-emerald-600 text-white'
                                : st === MENU_AVAILABILITY.TEMP_UNAVAILABLE
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-700 text-white'
                              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {MENU_AVAILABILITY_LABELS_VI[st]}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {isManagerOrOwner && (
              <form
                onSubmit={handleCreateMenuItem}
                className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3 h-fit"
              >
                <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-amber-600" />
                  Thêm món ăn mới vào thực đơn
                </h3>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tên món ăn:</label>
                  <input
                    type="text"
                    value={newMenuName}
                    onChange={(e) => setNewMenuName(e.target.value)}
                    placeholder="VD: Bò Lúc Lắc Khoai Tây"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Danh mục:</label>
                  <select
                    value={newMenuCategory}
                    onChange={(e) => setNewMenuCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    {menuAdmin.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameVi}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Giá bán (Số nguyên VND):
                  </label>
                  <input
                    type="number"
                    step="1000"
                    value={newMenuPrice}
                    onChange={(e) => setNewMenuPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Mô tả món:</label>
                  <textarea
                    rows={3}
                    value={newMenuDesc}
                    onChange={(e) => setNewMenuDesc(e.target.value)}
                    placeholder="Mô tả thành phần, hương vị..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
                >
                  Thêm món mới
                </button>
              </form>
            )}
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 6: QUẢN LÝ CA & BƯỚC 3 ĐỐI SOÁT KÉT TIỀN CUỐI CA (SHIFT RECONCILIATION)
           ==================================================================== */}
        {activeSection === 'SHIFTS' && (
          <div className="space-y-6">
            {activeShift ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Cột trái: Công thức tính Số dư tiền mặt lý thuyết & Phiếu thu/chi két */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="font-extrabold text-slate-900 text-sm">
                        Ca Đang Mở: {activeShift.shiftNameVi} ({activeShift.shiftCode})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Ngày vận hành: {activeShift.operatingDate}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                      {SHIFT_STATUS_LABELS_VI[activeShift.status]}
                    </span>
                  </div>

                  {/* Bảng công thức đối soát chuẩn */}
                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2 text-xs">
                    <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                      Công thức tính số dư tiền mặt lý thuyết tại két:
                    </div>
                    <div className="flex justify-between">
                      <span>(+) Số dư tiền mặt đầu ca:</span>
                      <span className="font-bold">{formatVnd(activeShift.openingCashBalanceVnd)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>(+) Tổng tiền mặt thực thu bán hàng (Đã xác nhận Bước 2):</span>
                      <span className="font-bold">
                        +{formatVnd(activeShift.confirmedNetCashCollectionsVnd)}
                      </span>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>(+) Thu tiền mặt khác (Nạp thêm tiền lẻ):</span>
                      <span className="font-bold">+{formatVnd(activeShift.otherCashInflowsVnd)}</span>
                    </div>
                    <div className="flex justify-between text-red-600">
                      <span>(-) Hoàn tiền mặt cho khách (Cash Refunds):</span>
                      <span className="font-bold">-{formatVnd(activeShift.cashRefundsVnd)}</span>
                    </div>
                    <div className="flex justify-between text-red-600">
                      <span>(-) Chi phí vận hành tiền mặt được duyệt:</span>
                      <span className="font-bold">
                        -{formatVnd(activeShift.authorizedCashExpensesVnd)}
                      </span>
                    </div>
                    <div className="flex justify-between text-red-600">
                      <span>(-) Rút quỹ / Trả tiền thừa CK dư:</span>
                      <span className="font-bold">-{formatVnd(activeShift.cashTransfersOutVnd)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-300 text-sm font-extrabold text-amber-800">
                      <span>(=) SỐ DƯ TIỀN MẶT LÝ THUYẾT CUỐI CA:</span>
                      <span>{formatVnd(activeShift.expectedClosingCashVnd)}</span>
                    </div>
                  </div>

                  {/* Ghi nhận thu/chi tiền mặt trong ca (Manager/Owner) */}
                  {isManagerOrOwner && (
                    <form
                      onSubmit={handleRecordCashMovement}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs"
                    >
                      <div className="font-bold text-slate-800">
                        Ghi nhận Phiếu Thu / Chi Tiền Mặt Tại Két Trong Ca
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={movementTypeInput}
                          onChange={(e) => setMovementTypeInput(e.target.value)}
                          className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                        >
                          <option value={CASH_MOVEMENT_TYPE.CASH_EXPENSE}>
                            (-) Chi phí tiền mặt được duyệt
                          </option>
                          <option value={CASH_MOVEMENT_TYPE.CASH_INFLOW_OTHER}>
                            (+) Nạp thêm tiền lẻ vào két
                          </option>
                          <option value={CASH_MOVEMENT_TYPE.CASH_TRANSFER_OUT}>
                            (-) Rút tiền khỏi két nộp về quỹ
                          </option>
                        </select>
                        <input
                          type="number"
                          step="1000"
                          placeholder="Số tiền (VND)"
                          value={movementAmountInput}
                          onChange={(e) => setMovementAmountInput(e.target.value)}
                          className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold"
                          required
                        />
                      </div>
                      <input
                        type="text"
                        placeholder="Lý do thu/chi (VD: Mua đá viên, rau thơm...)"
                        value={movementReasonInput}
                        onChange={(e) => setMovementReasonInput(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                        required
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-2 rounded-lg bg-slate-800 text-white font-bold"
                      >
                        Ghi sổ két tiền
                      </button>
                    </form>
                  )}
                </div>

                {/* Cột phải: BƯỚC 3 ĐỐI SOÁT KÉT TIỀN CUỐI CA */}
                <form
                  onSubmit={handleReconcileShift}
                  className="bg-white rounded-2xl p-5 border-2 border-amber-500 shadow-2xs space-y-4"
                >
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-sm">
                      BƯỚC 3: Kiểm Đếm & Đối Soát Két Tiền Cuối Ca
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Nhập tổng tiền mặt thực đếm trong ngăn kéo để hệ thống tự động tính chênh lệch
                      và khóa sổ ca.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tổng tiền mặt kiểm đếm thực tế tại két (VND):
                    </label>
                    <input
                      type="number"
                      step="1000"
                      value={actualCountedCashInput}
                      onChange={(e) => setActualCountedCashInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-extrabold text-base"
                      required
                    />
                  </div>

                  {/* Preview chênh lệch trực tiếp */}
                  {(() => {
                    const counted = Math.trunc(Number(actualCountedCashInput)) || 0;
                    const expected = activeShift.expectedClosingCashVnd;
                    const diff = counted - expected;
                    return (
                      <div
                        className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                          diff === 0
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : 'bg-red-50 border-red-300 text-red-900'
                        }`}
                      >
                        <div className="flex justify-between">
                          <span>Số dư tiền mặt lý thuyết:</span>
                          <span className="font-bold">{formatVnd(expected)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Tiền mặt thực tế kiểm đếm:</span>
                          <span className="font-bold">{formatVnd(counted)}</span>
                        </div>
                        <div className="flex justify-between pt-1.5 border-t border-current/20 text-sm font-extrabold">
                          <span>Chênh lệch két tiền (Thực tế - Lý thuyết):</span>
                          <span>
                            {diff > 0 ? '+' : ''}
                            {formatVnd(diff)}{' '}
                            {diff === 0 ? '(KHỚP QUỸ)' : diff < 0 ? '(THIẾU QUỸ)' : '(THỪA QUỸ)'}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Giải trình của Thu ngân (Bắt buộc nếu có chênh lệch):
                    </label>
                    <textarea
                      rows={2}
                      value={cashierReconExplanation}
                      onChange={(e) => setCashierReconExplanation(e.target.value)}
                      placeholder="Nhập ghi chú bàn giao hoặc giải trình nguyên nhân lệch két..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  {isManagerOrOwner && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Nhận xét phê duyệt của Quản lý / Chủ quán:
                      </label>
                      <input
                        type="text"
                        value={managerReconNote}
                        onChange={(e) => setManagerReconNote(e.target.value)}
                        placeholder="Ghi chú xác nhận của quản lý..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-sm shadow-md"
                  >
                    Chốt Đối Soát & Kết Thúc Ca Làm Việc
                  </button>
                </form>
              </div>
            ) : (
              /* FORM MỞ CA LÀM VIỆC MỚI */
              <form
                onSubmit={handleOpenNewShift}
                className="bg-white rounded-2xl p-6 border border-slate-200 max-w-lg space-y-4"
              >
                <h2 className="font-extrabold text-slate-900 text-base">
                  Mở Ca Làm Việc Mới & Bàn Giao Tiền Quỹ Đầu Ca
                </h2>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tên ca làm việc:</label>
                  <input
                    type="text"
                    value={newShiftName}
                    onChange={(e) => setNewShiftName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Số dư tiền mặt đầu ca trong két (VND):
                  </label>
                  <input
                    type="number"
                    step="1000"
                    value={newShiftOpeningCash}
                    onChange={(e) => setNewShiftOpeningCash(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                >
                  Kích Hoạt Ca Làm Việc Mới
                </button>
              </form>
            )}

            {/* Lịch sử các ca làm việc & biên bản đối soát */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
              <h3 className="font-extrabold text-slate-900 text-sm">
                Lịch Sử Các Ca Làm Việc & Biên Bản Đối Soát Két Tiền
              </h3>
              <div className="space-y-3">
                {shiftsData.shifts.map((sh) => (
                  <div
                    key={sh.id}
                    className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                        <span>
                          {sh.shiftCode} — {sh.shiftNameVi}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-100 text-amber-900">
                          {SHIFT_STATUS_LABELS_VI[sh.status]}
                        </span>
                      </div>
                      <div className="text-slate-600">
                        Thu ngân phụ trách: <strong>{sh.responsibleCashierName}</strong> • Đầu ca:{' '}
                        <strong>{formatVnd(sh.openingCashBalanceVnd)}</strong> • Thực thu TM:{' '}
                        <strong>{formatVnd(sh.confirmedNetCashCollectionsVnd)}</strong> • Lý thuyết:{' '}
                        <strong>{formatVnd(sh.expectedClosingCashVnd)}</strong>
                      </div>
                      {sh.actualCountedCashVnd !== null && (
                        <div className="font-bold">
                          Thực đếm: {formatVnd(sh.actualCountedCashVnd)} • Chênh lệch:{' '}
                          <span
                            className={
                              sh.cashDiscrepancyVnd < 0
                                ? 'text-red-600'
                                : sh.cashDiscrepancyVnd > 0
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }
                          >
                            {formatVnd(sh.cashDiscrepancyVnd)}
                          </span>
                          {sh.cashierNote && ` — Giải trình: "${sh.cashierNote}"`}
                        </div>
                      )}
                    </div>

                    {sh.status === SHIFT_STATUS.PENDING_MANAGER_APPROVAL && isManagerOrOwner && (
                      <button
                        onClick={() => handleApproveShiftDiscrepancy(sh.id)}
                        className="px-3.5 py-2 rounded-xl bg-amber-600 text-white font-bold"
                      >
                        Quản lý phê duyệt & Khóa sổ ca
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 7: NHẬT KÝ KIỂM TOÁN AUDIT, NHÂN SỰ & NGÂN HÀNG VIETQR
           ==================================================================== */}
        {activeSection === 'ADMIN' && isManagerOrOwner && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Cấu hình tài khoản ngân hàng nhận VietQR (Owner-only) */}
              <form
                onSubmit={handleUpdateBankAccount}
                className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-amber-600" />
                    Tài Khoản Ngân Hàng Thụ Hưởng VietQR (Chỉ Chủ Quán)
                  </h3>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-red-100 text-red-800 font-bold flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    Khóa bảo mật HMAC
                  </span>
                </div>

                <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  Đang áp dụng: <strong>{settingsData.activeBankConfig?.bankShortName}</strong> •
                  STK: <strong>{settingsData.activeBankConfig?.accountNumber}</strong> • Chủ TK:{' '}
                  <strong>{settingsData.activeBankConfig?.accountHolderName}</strong>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Ngân hàng thụ hưởng:
                  </label>
                  <select
                    value={bankBinInput}
                    onChange={(e) => setBankBinInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  >
                    {settingsData.supportedBanks.map((b) => (
                      <option key={b.bin} value={b.bin}>
                        {b.shortName} — {b.fullName} (BIN: {b.bin})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Số tài khoản nhận tiền:
                    </label>
                    <input
                      type="text"
                      value={bankAccNumberInput}
                      onChange={(e) => setBankAccNumberInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tên chủ tài khoản (Không dấu):
                    </label>
                    <input
                      type="text"
                      value={bankHolderInput}
                      onChange={(e) => setBankHolderInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold uppercase"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Xác nhận mật khẩu Chủ nhà hàng (OWNER):
                  </label>
                  <input
                    type="password"
                    value={ownerPasswordInput}
                    onChange={(e) => setOwnerPasswordInput(e.target.value)}
                    placeholder="Nhập mật khẩu Chủ quán (VD: Owner@123)..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs"
                >
                  Cập Nhật Tài Khoản Ngân Hàng Nhận VietQR
                </button>
              </form>

              {/* Danh sách nhân sự & Trạng thái kết nối Supabase / Windows Server */}
              <div className="space-y-4">
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-2.5">
                  <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-amber-600" />
                    Danh sách Nhân sự & Phân quyền ({employees.length})
                  </h3>
                  <div className="space-y-2">
                    {employees.map((emp) => (
                      <div
                        key={emp.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{emp.fullName}</span>{' '}
                          <span className="text-slate-500">({emp.username})</span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[11px]">
                          {ROLE_LABELS_VI[emp.roleCode]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {healthInfo && (
                  <form
                    onSubmit={handleSaveAndConnectSupabase}
                    className="bg-white rounded-2xl p-5 border-2 border-emerald-500 shadow-2xs text-xs space-y-3"
                  >
                    <div className="font-extrabold text-slate-900 text-sm flex items-center justify-between">
                      <span>Kết Nối Cơ Sở Dữ Liệu Supabase PostgreSQL</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          healthInfo.supabaseConnected
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {healthInfo.supabaseConnected ? 'ĐÃ KẾT NỐI SUPABASE' : 'CHƯA CẤU HÌNH URL'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                      <div>
                        Hệ điều hành máy chủ: <strong>{healthInfo.osPlatform}</strong>
                      </div>
                      <div>
                        Trạng thái hiện tại: <strong>{healthInfo.supabaseStatusMessage}</strong>
                      </div>
                      {supabaseTestStatus?.maskedUrl && (
                        <div>
                          URL đang dùng: <code className="text-[11px]">{supabaseTestStatus.maskedUrl}</code>
                        </div>
                      )}
                    </div>

                    {user.roleCode === ROLES.OWNER && (
                      <>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            DATABASE_URL (Supabase Transaction Pooler - Cổng 6543):
                          </label>
                          <input
                            type="text"
                            value={supabaseDbUrlInput}
                            onChange={(e) => setSupabaseDbUrlInput(e.target.value)}
                            placeholder="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-[11px]"
                            required
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            DIRECT_URL (Supabase Direct Connection - Cổng 5432, tùy chọn):
                          </label>
                          <input
                            type="text"
                            value={supabaseDirectUrlInput}
                            onChange={(e) => setSupabaseDirectUrlInput(e.target.value)}
                            placeholder="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-[11px]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                        >
                          Lưu Vào .env & Kết Nối Supabase Ngay
                        </button>
                      </>
                    )}
                  </form>
                )}
              </div>
            </div>

            {/* Nhật ký kiểm toán bất biến (Immutable Audit Logs) */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
              <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-amber-600" />
                Nhật Ký Kiểm Toán Hệ Thống Bất Biến (Audit Trail — {auditLogs.length} sự kiện gần nhất)
              </h3>
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 uppercase sticky top-0">
                    <tr>
                      <th className="p-2.5">Thời gian</th>
                      <th className="p-2.5">Mã hành động</th>
                      <th className="p-2.5">Đối tượng</th>
                      <th className="p-2.5">Vai trò thực hiện</th>
                      <th className="p-2.5">Lý do / Trạng thái mới</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-2.5 text-slate-500 whitespace-nowrap">
                          {new Date(log.occurredAt).toLocaleString('vi-VN')}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-slate-900">
                          {log.actionCode}
                        </td>
                        <td className="p-2.5">
                          {log.entityType} ({log.entityId.slice(0, 12)})
                        </td>
                        <td className="p-2.5 font-semibold">
                          {ROLE_LABELS_VI[log.actorRole] || log.actorRole || 'Khách / Hệ thống'}
                        </td>
                        <td className="p-2.5 text-slate-600 max-w-md truncate">
                          {log.reasonVi || log.newStateJson || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Modal In Mã QR Bàn */}
      {qrModalTable && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-700">
              Mã QR Đặt Món & Thanh Toán Tại Bàn
            </div>
            <h3 className="text-2xl font-extrabold text-slate-900">
              {qrModalTable.tableNameVi}
            </h3>
            <p className="text-xs text-slate-500">{qrModalTable.areaNameVi}</p>
            <img
              src={qrModalTable.qrDataUrl}
              alt={qrModalTable.tableCode}
              className="w-56 h-56 mx-auto border-2 border-slate-200 rounded-2xl p-2"
            />
            <div className="text-[11px] text-slate-500 break-all bg-slate-50 p-2 rounded-lg font-mono">
              {qrModalTable.qrScanUrl}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 text-white font-bold text-xs"
              >
                In Mã QR Bàn
              </button>
              {isManagerOrOwner && (
                <button
                  onClick={() => handleRegenerateQrToken(qrModalTable.id)}
                  disabled={busy}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 text-white font-bold text-xs"
                >
                  Đổi Mã QR Mới
                </button>
              )}
              <button
                onClick={() => setQrModalTable(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
