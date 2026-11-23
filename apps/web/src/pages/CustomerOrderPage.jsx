// ============================================================================
// CUSTOMER MOBILE QR ORDERING & CHECKOUT PAGE (100% TIẾNG VIỆT)
// Bao gồm:
//  - Định danh bàn qua mã QR & cô lập phiên bàn (TableSession)
//  - Duyệt thực đơn theo danh mục, trạng thái Đang bán / Tạm hết hàng
//  - Giỏ hàng, ghi chú món, chống bấm đúp (Idempotency Key)
//  - Theo dõi trạng thái bếp chế biến theo thời gian thực (Socket.IO)
//  - Gọi thêm món vào cùng phiên bàn & Mở khóa hóa đơn khi cần gọi thêm
//  - BƯỚC 1: Khai báo tiền mặt khách đưa & tính tiền thừa dự kiến
//  - Thanh toán chuyển khoản VietQR động & trạng thái chờ xác thực
// ============================================================================

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Utensils,
  ShoppingCart,
  Receipt,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Plus,
  Minus,
  Banknote,
  QrCode,
  RefreshCw,
  Unlock,
  ChefHat,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import {
  formatVnd,
  getSuggestedCashAmounts,
  MENU_AVAILABILITY,
  MENU_AVAILABILITY_LABELS_VI,
  ORDER_STATUS_LABELS_VI,
  BILL_STATUS,
  BILL_STATUS_LABELS_VI,
  SESSION_STATUS,
  SESSION_STATUS_LABELS_VI,
  CASH_DECLARATION_STATUS,
  CASH_DECLARATION_STATUS_LABELS_VI,
  BANK_TRANSFER_STATUS_LABELS_VI,
} from '@qr-restaurant/shared';
import { apiRequest, getSocket } from '../api/client.js';

export default function CustomerOrderPage() {
  const { tableCode = 'A01' } = useParams();
  const [searchParams] = useSearchParams();
  const qrTokenFromUrl = searchParams.get('k') || 'qrtok_a01_8f9e2d1c';

  const [menuData, setMenuData] = useState({ restaurant: null, categories: [], items: [] });
  const [sessionBundle, setSessionBundle] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [activeTab, setActiveTab] = useState('MENU'); // 'MENU' | 'ORDERS' | 'BILL'
  const [cart, setCart] = useState([]);
  const [orderNote, setOrderNote] = useState('');
  const [cartIdempotencyKey, setCartIdempotencyKey] = useState(() => `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  // Payment States
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('CASH'); // 'CASH' | 'VIETQR'
  const [declaredCashInput, setDeclaredCashInput] = useState('');
  const [handoverChecked, setHandoverChecked] = useState(true);
  const [activeVietQr, setActiveVietQr] = useState(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);
  const [errorBanner, setErrorBanner] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const storageKey = `qr_cust_session_${tableCode.toUpperCase()}`;

  const loadMenuAndSession = useCallback(async () => {
    try {
      setErrorBanner(null);
      const [menuRes, scanRes] = await Promise.all([
        apiRequest('/customer/menu'),
        apiRequest('/customer/table-session/scan', {
          method: 'POST',
          body: {
            tableCode,
            qrSecretToken: qrTokenFromUrl,
          },
        }),
      ]);
      setMenuData(menuRes);
      setSessionBundle(scanRes);
      if (scanRes?.session) {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            sessionId: scanRes.session.id,
            accessToken: scanRes.session.customerAccessToken,
          })
        );
      }
      if (scanRes?.bill?.balanceDueVnd && !declaredCashInput) {
        setDeclaredCashInput(String(scanRes.bill.balanceDueVnd));
      }
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setLoading(false);
    }
  }, [tableCode, qrTokenFromUrl, storageKey, declaredCashInput]);

  useEffect(() => {
    loadMenuAndSession();
  }, [loadMenuAndSession]);

  // Kết nối Socket.IO thời gian thực cho bàn ăn
  useEffect(() => {
    if (!sessionBundle?.session?.id) return;
    const socket = getSocket();
    socket.emit('join:table-session', {
      tableSessionId: sessionBundle.session.id,
      customerAccessToken: sessionBundle.session.customerAccessToken,
    });

    const handleRealtimeRefresh = () => {
      loadMenuAndSession();
    };

    socket.on('order:new', handleRealtimeRefresh);
    socket.on('order:status_changed', handleRealtimeRefresh);
    socket.on('order:item_cancelled', (payload) => {
      showToast(`Thông báo từ bếp: Món "${payload.itemNameVi}" đã hủy (${payload.reasonVi})`, 'warning');
      handleRealtimeRefresh();
    });
    socket.on('menu:availability_changed', handleRealtimeRefresh);
    socket.on('menu:updated', handleRealtimeRefresh);
    socket.on('session:activated', () => {
      showToast('Nhân viên đã xác nhận bàn của quý khách!', 'success');
      handleRealtimeRefresh();
    });
    socket.on('payment:cash_confirmed', () => {
      showToast('Nhân viên đã xác nhận thu tiền mặt thành công. Cảm ơn quý khách!', 'success');
      handleRealtimeRefresh();
    });
    socket.on('payment:cash_declaration_rejected', (payload) => {
      showToast(`Thu ngân phản hồi: ${payload.reasonVi}`, 'error');
      handleRealtimeRefresh();
    });
    socket.on('payment:vietqr_verified', () => {
      showToast('Đã xác thực chuyển khoản VietQR thành công. Cảm ơn quý khách!', 'success');
      handleRealtimeRefresh();
    });
    socket.on('bill:unlocked', handleRealtimeRefresh);

    return () => {
      socket.off('order:new', handleRealtimeRefresh);
      socket.off('order:status_changed', handleRealtimeRefresh);
      socket.off('order:item_cancelled');
      socket.off('menu:availability_changed', handleRealtimeRefresh);
      socket.off('menu:updated', handleRealtimeRefresh);
      socket.off('session:activated');
      socket.off('payment:cash_confirmed');
      socket.off('payment:cash_declaration_rejected');
      socket.off('payment:vietqr_verified');
      socket.off('bill:unlocked', handleRealtimeRefresh);
    };
  }, [sessionBundle?.session?.id, sessionBundle?.session?.customerAccessToken, loadMenuAndSession]);

  const filteredItems = useMemo(() => {
    if (selectedCategory === 'ALL') return menuData.items;
    return menuData.items.filter((i) => i.categoryId === selectedCategory);
  }, [menuData.items, selectedCategory]);

  const cartTotalVnd = useMemo(
    () => cart.reduce((sum, item) => sum + item.priceVnd * item.quantity, 0),
    [cart]
  );

  const cartTotalQty = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const addToCart = (menuItem) => {
    if (menuItem.availabilityStatus !== MENU_AVAILABILITY.AVAILABLE) {
      showToast(`Món "${menuItem.nameVi}" hiện đang tạm hết hàng.`, 'error');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItemId === menuItem.id);
      if (existing) {
        return prev.map((c) =>
          c.menuItemId === menuItem.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [
        ...prev,
        {
          menuItemId: menuItem.id,
          nameVi: menuItem.nameVi,
          priceVnd: menuItem.priceVnd,
          quantity: 1,
          specialNoteVi: '',
        },
      ];
    });
  };

  const updateCartQty = (menuItemId, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItemId === menuItemId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const updateCartItemNote = (menuItemId, note) => {
    setCart((prev) =>
      prev.map((c) => (c.menuItemId === menuItemId ? { ...c, specialNoteVi: note } : c))
    );
  };

  const handleSubmitOrder = async () => {
    if (!sessionBundle?.session || cart.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await apiRequest('/customer/orders', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
          'idempotency-key': cartIdempotencyKey,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
          items: cart.map((c) => ({
            menuItemId: c.menuItemId,
            quantity: c.quantity,
            specialNoteVi: c.specialNoteVi,
          })),
          noteVi: orderNote,
          idempotencyKey: cartIdempotencyKey,
        },
      });
      setCart([]);
      setOrderNote('');
      setCartIdempotencyKey(`ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      showToast('Đã gửi đơn gọi món xuống bếp thành công!', 'success');
      setActiveTab('ORDERS');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockBillForAddOn = async () => {
    if (!sessionBundle?.session) return;
    setSubmitting(true);
    try {
      await apiRequest('/customer/bill/unlock', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
        },
      });
      setActiveVietQr(null);
      showToast('Đã mở khóa hóa đơn. Quý khách có thể chọn thêm món mới!', 'success');
      setActiveTab('MENU');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // BƯỚC 1: KHÁCH KHAI BÁO SỐ TIỀN MẶT ĐƯA
  const handleDeclareCashPayment = async (e) => {
    e.preventDefault();
    if (!sessionBundle?.session || submitting) return;
    const numericCash = Math.trunc(Number(String(declaredCashInput).replace(/[^0-9]/g, '')));
    setSubmitting(true);
    try {
      const res = await apiRequest('/customer/payments/cash-declaration', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
          declaredCashAmountVnd: numericCash,
          customerHandoverConfirmed: handoverChecked,
          idempotencyKey: `cdecl-${sessionBundle.bill.id}-${numericCash}-${Date.now()}`,
        },
      });
      showToast(res.messageVi, 'success');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateVietQr = async () => {
    if (!sessionBundle?.session || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest('/customer/payments/vietqr', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
        },
      });
      setActiveVietQr(res.bankTransfer);
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimBankTransferred = async (transferId) => {
    if (!sessionBundle?.session || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest(`/customer/payments/vietqr/${transferId}/claim`, {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          customerAccessToken: sessionBundle.session.customerAccessToken,
        },
      });
      showToast(res.messageVi, 'success');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const bill = sessionBundle?.bill;
  const session = sessionBundle?.session;
  const isBillLocked = bill?.status === BILL_STATUS.LOCKED_FOR_PAYMENT;
  const latestCashDecl = sessionBundle?.cashDeclarations?.[0] || null;
  const latestCashConf = sessionBundle?.cashConfirmations?.[0] || null;
  const latestBankTransfer = activeVietQr || sessionBundle?.bankTransfers?.[0] || null;

  const numericDeclaredCash = Math.trunc(Number(String(declaredCashInput).replace(/[^0-9]/g, ''))) || 0;
  const expectedChangePreviewVnd =
    bill && numericDeclaredCash >= bill.balanceDueVnd
      ? numericDeclaredCash - bill.balanceDueVnd
      : 0;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 border-4 border-amber-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-slate-600 font-medium">Đang tải thực đơn & phiên bàn {tableCode}...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-28 max-w-xl mx-auto shadow-xl border-x border-slate-200">
      {/* Toast thông báo */}
      {toast && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold max-w-md w-[92%] flex items-center gap-2 ${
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

      {/* Header Nhà Hàng & Thông Tin Bàn */}
      <header className="bg-gradient-to-r from-amber-700 to-orange-700 text-white p-4 sticky top-0 z-30 shadow-md">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Utensils className="w-5 h-5 text-amber-200" />
              <h1 className="font-bold text-lg leading-tight">
                {menuData.restaurant?.name || 'Nhà Hàng Quê Hương QR'}
              </h1>
            </div>
            <p className="text-xs text-amber-100 mt-0.5">{menuData.restaurant?.address}</p>
          </div>
          <div className="bg-white/15 backdrop-blur-sm px-3 py-1.5 rounded-xl text-right border border-white/20">
            <div className="text-[11px] uppercase tracking-wider text-amber-100">Bàn hiện tại</div>
            <div className="text-lg font-extrabold">{sessionBundle?.table?.tableCode || tableCode}</div>
          </div>
        </div>

        {/* Thanh trạng thái phiên phục vụ */}
        {session && (
          <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Mã phiên: <strong>{session.sessionCode}</strong></span>
            </div>
            <span className="bg-black/20 px-2.5 py-0.5 rounded-full font-medium">
              {SESSION_STATUS_LABELS_VI[session.status] || session.status}
            </span>
          </div>
        )}
      </header>

      {errorBanner && (
        <div className="m-4 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Thông báo phiên bàn</div>
            <p className="mt-0.5">{errorBanner}</p>
          </div>
        </div>
      )}

      {/* Cảnh báo nếu hóa đơn đang khóa chờ thanh toán */}
      {isBillLocked && (
        <div className="mx-4 mt-3 p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex items-center justify-between gap-3">
          <div className="text-xs text-amber-900">
            <div className="font-bold flex items-center gap-1.5 text-amber-800">
              <Clock className="w-4 h-4" />
              Đang chờ xác nhận thanh toán ({formatVnd(bill.balanceDueVnd)})
            </div>
            <p className="mt-0.5">
              Hóa đơn đang tạm khóa gọi thêm món để đảm bảo chính xác số tiền thanh toán.
            </p>
          </div>
          <button
            onClick={handleUnlockBillForAddOn}
            disabled={submitting}
            className="shrink-0 px-3 py-2 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1"
          >
            <Unlock className="w-3.5 h-3.5" />
            Gọi thêm món
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="grid grid-cols-3 bg-white border-b border-slate-200 sticky top-[96px] z-20">
        <button
          onClick={() => setActiveTab('MENU')}
          className={`py-3 text-sm font-semibold border-b-2 flex items-center justify-center gap-1.5 ${
            activeTab === 'MENU'
              ? 'border-amber-600 text-amber-700 bg-amber-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          <Utensils className="w-4 h-4" />
          Thực đơn
        </button>
        <button
          onClick={() => setActiveTab('ORDERS')}
          className={`py-3 text-sm font-semibold border-b-2 flex items-center justify-center gap-1.5 ${
            activeTab === 'ORDERS'
              ? 'border-amber-600 text-amber-700 bg-amber-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          <ChefHat className="w-4 h-4" />
          Món đã gọi ({sessionBundle?.orders?.length || 0})
        </button>
        <button
          onClick={() => setActiveTab('BILL')}
          className={`py-3 text-sm font-semibold border-b-2 flex items-center justify-center gap-1.5 ${
            activeTab === 'BILL'
              ? 'border-amber-600 text-amber-700 bg-amber-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          <Receipt className="w-4 h-4" />
          Thanh toán
        </button>
      </div>

      {/* TAB 1: THỰC ĐƠN & GIỎ HÀNG */}
      {activeTab === 'MENU' && (
        <div className="p-4 space-y-4">
          {/* Bộ lọc danh mục */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                selectedCategory === 'ALL'
                  ? 'bg-amber-700 text-white shadow-sm'
                  : 'bg-white text-slate-700 border border-slate-200'
              }`}
            >
              Tất cả món ({menuData.items.length})
            </button>
            {menuData.categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                  selectedCategory === cat.id
                    ? 'bg-amber-700 text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-slate-200'
                }`}
              >
                {cat.nameVi}
              </button>
            ))}
          </div>

          {/* Danh sách món ăn */}
          <div className="space-y-3">
            {filteredItems.map((item) => {
              const isAvailable = item.availabilityStatus === MENU_AVAILABILITY.AVAILABLE;
              const inCart = cart.find((c) => c.menuItemId === item.id);

              return (
                <div
                  key={item.id}
                  className={`bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex gap-3 ${
                    !isAvailable ? 'opacity-65 bg-slate-50' : ''
                  }`}
                >
                  <img
                    src={item.imageUrl}
                    alt={item.nameVi}
                    className="w-24 h-24 rounded-lg object-cover shrink-0 bg-slate-100"
                  />
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-slate-900 text-sm leading-snug">
                          {item.nameVi}
                        </h3>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            isAvailable
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {MENU_AVAILABILITY_LABELS_VI[item.availabilityStatus]}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 line-clamp-2 mt-1">
                        {item.descriptionVi}
                      </p>
                    </div>

                    <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-slate-100">
                      <span className="font-extrabold text-amber-700 text-sm">
                        {formatVnd(item.priceVnd)}
                      </span>

                      {!isAvailable ? (
                        <span className="text-xs text-red-600 font-semibold">Tạm hết hàng</span>
                      ) : inCart ? (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => updateCartQty(item.id, -1)}
                            className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-bold text-sm w-5 text-center">
                            {inCart.quantity}
                          </span>
                          <button
                            onClick={() => updateCartQty(item.id, 1)}
                            className="w-7 h-7 rounded-lg bg-amber-600 hover:bg-amber-700 flex items-center justify-center text-white"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => addToCart(item)}
                          disabled={isBillLocked}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Chọn món
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Giỏ hàng & Xác nhận gửi bếp */}
          {cart.length > 0 && (
            <div className="bg-white rounded-2xl p-4 border-2 border-amber-500 shadow-lg space-y-3 mt-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                  <ShoppingCart className="w-4 h-4 text-amber-600" />
                  Giỏ hàng đang chọn ({cartTotalQty} món)
                </h3>
                <button
                  onClick={() => setCart([])}
                  className="text-xs text-red-600 hover:underline font-medium"
                >
                  Xóa giỏ hàng
                </button>
              </div>

              <div className="space-y-2.5">
                {cart.map((c) => (
                  <div key={c.menuItemId} className="text-xs space-y-1 bg-slate-50 p-2.5 rounded-lg">
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span>
                        {c.nameVi} x {c.quantity}
                      </span>
                      <span>{formatVnd(c.priceVnd * c.quantity)}</span>
                    </div>
                    <input
                      type="text"
                      placeholder="Ghi chú riêng cho món này (VD: Ít cay, không hành...)"
                      value={c.specialNoteVi}
                      onChange={(e) => updateCartItemNote(c.menuItemId, e.target.value)}
                      className="w-full px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                ))}
              </div>

              <input
                type="text"
                placeholder="Ghi chú chung cho cả đợt gọi món..."
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <div>
                  <div className="text-xs text-slate-500">Tạm tính đợt gọi này</div>
                  <div className="text-lg font-extrabold text-amber-700">
                    {formatVnd(cartTotalVnd)}
                  </div>
                </div>
                <button
                  onClick={handleSubmitOrder}
                  disabled={submitting || isBillLocked}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-400 text-white font-bold text-sm shadow-md"
                >
                  {submitting ? 'Đang gửi đơn...' : 'Gửi Đơn Xuống Bếp'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: THEO DÕI MÓN ĐÃ GỌI */}
      {activeTab === 'ORDERS' && (
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-800 text-sm">
              Lịch sử các đợt gọi món của Bàn {sessionBundle?.table?.tableCode}
            </h2>
            <button
              onClick={loadMenuAndSession}
              className="text-xs text-amber-700 font-semibold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Làm mới
            </button>
          </div>

          {!sessionBundle?.orders?.length ? (
            <div className="bg-white rounded-xl p-8 text-center border border-slate-200 space-y-2">
              <ChefHat className="w-10 h-10 text-slate-400 mx-auto" />
              <div className="font-semibold text-slate-700 text-sm">Bàn chưa có đơn gọi món nào</div>
              <p className="text-xs text-slate-500">
                Quý khách vui lòng chọn món tại mục Thực đơn để gửi xuống bếp.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {sessionBundle.orders.map((ord) => (
                <div
                  key={ord.id}
                  className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs space-y-2.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div>
                      <span className="text-xs font-bold text-amber-700">
                        Đợt gọi #{ord.batchNumber} ({ord.orderCode})
                      </span>
                      <div className="text-[11px] text-slate-400">
                        Lúc {new Date(ord.submittedAt).toLocaleTimeString('vi-VN')}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                      {ORDER_STATUS_LABELS_VI[ord.status] || ord.status}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {ord.items.map((item) => (
                      <div
                        key={item.id}
                        className={`flex items-start justify-between text-xs ${
                          item.status === 'CANCELLED' ? 'line-through text-slate-400' : 'text-slate-800'
                        }`}
                      >
                        <div>
                          <div className="font-semibold">
                            {item.itemNameViSnapshot} x {item.quantity}
                          </div>
                          {item.specialNoteVi && (
                            <div className="text-[11px] text-slate-500">Ghi chú: {item.specialNoteVi}</div>
                          )}
                          {item.cancelReason && (
                            <div className="text-[11px] text-red-600 font-medium">
                              Đã hủy: {item.cancelReason}
                            </div>
                          )}
                        </div>
                        <div className="text-right">
                          <div className="font-bold">{formatVnd(item.lineTotalVnd)}</div>
                          <div className="text-[10px] text-slate-500">
                            {ORDER_STATUS_LABELS_VI[item.status] || item.status}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              onClick={() => setActiveTab('MENU')}
              className="flex-1 py-2.5 rounded-xl bg-white border border-amber-600 text-amber-700 font-bold text-xs"
            >
              + Gọi thêm món
            </button>
            <button
              onClick={() => setActiveTab('BILL')}
              className="flex-1 py-2.5 rounded-xl bg-amber-600 text-white font-bold text-xs"
            >
              Xem hóa đơn & Thanh toán
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: XEM HÓA ĐƠN & THANH TOÁN (TIỀN MẶT 3 BƯỚC HOẶC VIETQR) */}
      {activeTab === 'BILL' && bill && (
        <div className="p-4 space-y-4">
          {/* Tóm tắt hóa đơn */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div>
                <h2 className="font-bold text-slate-900 text-sm">
                  Hóa đơn thanh toán: {bill.billCode}
                </h2>
                <p className="text-xs text-slate-500">
                  Bàn {bill.tableCode} • Phiên {session?.sessionCode}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                  bill.status === BILL_STATUS.PAID
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {BILL_STATUS_LABELS_VI[bill.status] || bill.status}
              </span>
            </div>

            <div className="space-y-1.5 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Tổng tiền món ăn:</span>
                <span className="font-semibold text-slate-900">{formatVnd(bill.subtotalVnd)}</span>
              </div>
              {bill.discountVnd > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Giảm giá:</span>
                  <span>-{formatVnd(bill.discountVnd)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-100">
                <span>Tổng thanh toán:</span>
                <span className="text-amber-700 text-base">{formatVnd(bill.totalAmountVnd)}</span>
              </div>
              {bill.paidAmountVnd > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Đã thanh toán (Xác thực):</span>
                  <span>{formatVnd(bill.paidAmountVnd)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-red-700">
                <span>Số tiền còn phải thanh toán:</span>
                <span>{formatVnd(bill.balanceDueVnd)}</span>
              </div>
            </div>
          </div>

          {/* Trạng thái khi ĐÃ THANH TOÁN ĐỦ */}
          {bill.status === BILL_STATUS.PAID ? (
            <div className="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-5 text-center space-y-2">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <h3 className="font-extrabold text-emerald-900 text-base">
                ĐÃ HOÀN TẤT THANH TOÁN
              </h3>
              <p className="text-xs text-emerald-800">
                Hóa đơn {bill.billCode} ({formatVnd(bill.totalAmountVnd)}) đã được xác nhận thu đủ.
                Cảm ơn quý khách và hẹn gặp lại!
              </p>
              {latestCashConf && (
                <div className="mt-3 p-3 bg-white rounded-xl text-left text-xs space-y-1 border border-emerald-200">
                  <div className="font-bold text-slate-800">Biên lai xác nhận thu tiền mặt:</div>
                  <div className="flex justify-between">
                    <span>Tiền khách đưa thực tế:</span>
                    <span className="font-semibold">{formatVnd(latestCashConf.actualCashReceivedVnd)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tiền thừa đã thối lại:</span>
                    <span className="font-semibold">{formatVnd(latestCashConf.actualChangeReturnedVnd)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-800">
                    <span>Thực thu vào hóa đơn:</span>
                    <span>{formatVnd(latestCashConf.netCashCollectedVnd)}</span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* CHỌN PHƯƠNG THỨC THANH TOÁN */
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-4">
              <h3 className="font-bold text-slate-900 text-sm">Chọn phương thức thanh toán</h3>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedPaymentMethod('CASH')}
                  className={`p-3 rounded-xl border-2 text-left flex items-center gap-2.5 ${
                    selectedPaymentMethod === 'CASH'
                      ? 'border-amber-600 bg-amber-50/60 text-amber-900'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <Banknote className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-bold text-xs">Tiền mặt tại bàn</div>
                    <div className="text-[10px] text-slate-500">Khai báo & Tính tiền thối</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedPaymentMethod('VIETQR');
                    handleGenerateVietQr();
                  }}
                  className={`p-3 rounded-xl border-2 text-left flex items-center gap-2.5 ${
                    selectedPaymentMethod === 'VIETQR'
                      ? 'border-amber-600 bg-amber-50/60 text-amber-900'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <QrCode className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-bold text-xs">Chuyển khoản VietQR</div>
                    <div className="text-[10px] text-slate-500">Quét mã chuẩn NAPAS</div>
                  </div>
                </button>
              </div>

              {/* PHƯƠNG THỨC 1: KHAI BÁO TIỀN MẶT (BƯỚC 1 TRONG QUY TRÌNH 3 BƯỚC) */}
              {selectedPaymentMethod === 'CASH' && (
                <form onSubmit={handleDeclareCashPayment} className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-xs space-y-1">
                    <div className="font-bold text-amber-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-amber-700" />
                      Bước 1: Khai báo số tiền mặt đưa cho nhân viên
                    </div>
                    <p className="text-amber-800">
                      Vui lòng chọn hoặc nhập số tiền mặt quý khách đưa để hệ thống tính sẵn tiền thừa
                      và thông báo nhân viên mang tiền thối ra bàn.
                    </p>
                  </div>

                  {/* Các nút chọn nhanh mệnh giá tiền Việt Nam */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Chọn nhanh mệnh giá tiền mặt khách đưa:
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {getSuggestedCashAmounts(bill.balanceDueVnd).map((amt) => (
                        <button
                          type="button"
                          key={amt}
                          onClick={() => setDeclaredCashInput(String(amt))}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                            numericDeclaredCash === amt
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {amt === bill.balanceDueVnd ? `Đưa đủ ${formatVnd(amt)}` : formatVnd(amt)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Số tiền mặt khách đưa (VND):
                    </label>
                    <input
                      type="number"
                      step="1000"
                      min={bill.balanceDueVnd}
                      value={declaredCashInput}
                      onChange={(e) => setDeclaredCashInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold text-base text-slate-900"
                      required
                    />
                  </div>

                  {/* Bảng đối chiếu Số tiền hóa đơn - Tiền khách đưa - Tiền thừa dự kiến */}
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Số tiền hóa đơn cần thanh toán:</span>
                      <span className="font-bold text-slate-900">{formatVnd(bill.balanceDueVnd)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Số tiền mặt quý khách khai báo đưa:</span>
                      <span className="font-bold text-amber-700">{formatVnd(numericDeclaredCash)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200 text-sm font-extrabold text-emerald-700">
                      <span>Tiền thừa nhân viên cần thối lại:</span>
                      <span>{formatVnd(expectedChangePreviewVnd)}</span>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={handoverChecked}
                      onChange={(e) => setHandoverChecked(e.target.checked)}
                      className="rounded text-amber-600"
                    />
                    <span>Tôi xác nhận đưa số tiền mặt này cho nhân viên phục vụ/thu ngân</span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting || numericDeclaredCash < bill.balanceDueVnd}
                    className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white font-bold text-sm shadow-md"
                  >
                    {submitting
                      ? 'Đang gửi khai báo...'
                      : `Xác nhận khai báo đưa ${formatVnd(numericDeclaredCash)}`}
                  </button>

                  {/* Hiển thị trạng thái khai báo hiện tại (TUYỆT ĐỐI RÕ RÀNG LÀ ĐANG CHỜ NHÂN VIÊN XÁC NHẬN) */}
                  {latestCashDecl && (
                    <div className="mt-3 p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 text-xs space-y-1.5">
                      <div className="font-extrabold text-amber-900 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-amber-700 animate-spin" />
                        CHƯA HOÀN TẤT — ĐANG CHỜ NHÂN VIÊN XÁC NHẬN THU TIỀN
                      </div>
                      <div className="text-amber-800">
                        Mã khai báo: <strong>{latestCashDecl.declarationCode}</strong> • Trạng thái:{' '}
                        <strong>
                          {CASH_DECLARATION_STATUS_LABELS_VI[latestCashDecl.status] ||
                            latestCashDecl.status}
                        </strong>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                        <div className="bg-white p-2 rounded-lg border border-amber-200">
                          <div className="text-[10px] text-slate-500">Hóa đơn</div>
                          <div className="font-bold text-slate-900">
                            {formatVnd(latestCashDecl.billAmountSnapshotVnd)}
                          </div>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-amber-200">
                          <div className="text-[10px] text-slate-500">Khách khai đưa</div>
                          <div className="font-bold text-amber-700">
                            {formatVnd(latestCashDecl.declaredCashTenderedVnd)}
                          </div>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-amber-200">
                          <div className="text-[10px] text-slate-500">Tiền thừa dự kiến</div>
                          <div className="font-bold text-emerald-700">
                            {formatVnd(latestCashDecl.expectedChangeVnd)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </form>
              )}

              {/* PHƯƠNG THỨC 2: CHUYỂN KHOẢN VIETQR */}
              {selectedPaymentMethod === 'VIETQR' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 text-center">
                  {latestBankTransfer ? (
                    <div className="space-y-3">
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 inline-block mx-auto">
                        {latestBankTransfer.qrDataUrl ? (
                          <img
                            src={latestBankTransfer.qrDataUrl}
                            alt="Mã thanh toán VietQR"
                            className="w-56 h-56 mx-auto rounded-lg bg-white p-2 border border-slate-200"
                          />
                        ) : (
                          <div className="w-56 h-56 flex items-center justify-center text-xs text-slate-500">
                            Đang tạo mã QR...
                          </div>
                        )}
                        <div className="text-xs font-bold text-slate-800 mt-2">
                          Quét bằng mọi ứng dụng Ngân hàng (VietQR / NAPAS 247)
                        </div>
                      </div>

                      <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-left text-xs space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Ngân hàng thụ hưởng:</span>
                          <span className="font-bold text-slate-900">
                            {latestBankTransfer.bankShortName || latestBankTransfer.bankBin}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Số tài khoản:</span>
                          <span className="font-bold text-slate-900">
                            {latestBankTransfer.accountNumber}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Chủ tài khoản:</span>
                          <span className="font-bold text-slate-900">
                            {latestBankTransfer.accountHolderName}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Số tiền chính xác:</span>
                          <span className="font-extrabold text-amber-700">
                            {formatVnd(latestBankTransfer.expectedAmountVnd)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Nội dung chuyển khoản:</span>
                          <span className="font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                            {latestBankTransfer.paymentReference}
                          </span>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-slate-200">
                          <span className="text-slate-500">Trạng thái xác thực:</span>
                          <span className="font-bold text-amber-700">
                            {BANK_TRANSFER_STATUS_LABELS_VI[latestBankTransfer.status] ||
                              latestBankTransfer.status}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleClaimBankTransferred(latestBankTransfer.id)}
                        disabled={submitting}
                        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md"
                      >
                        Tôi đã hoàn tất chuyển khoản trên App Ngân hàng
                      </button>
                      <p className="text-[11px] text-slate-500">
                        * Lưu ý: Hóa đơn chỉ được đóng sau khi hệ thống/quản lý xác thực tiền đã vào tài khoản nhà hàng.
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGenerateVietQr}
                      className="px-4 py-2.5 rounded-xl bg-amber-600 text-white font-bold text-xs"
                    >
                      Tạo mã thanh toán VietQR
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Thanh nổi dưới đáy khi có món trong giỏ hàng */}
      {activeTab === 'MENU' && cart.length > 0 && (
        <div className="fixed bottom-0 left-1/2 -translate-x-1/2 max-w-xl w-full bg-slate-900 text-white p-3.5 flex items-center justify-between z-40 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600 flex items-center justify-center font-extrabold">
              {cartTotalQty}
            </div>
            <div>
              <div className="text-xs text-slate-300">Giỏ hàng chưa gửi bếp</div>
              <div className="font-extrabold text-base text-amber-400">
                {formatVnd(cartTotalVnd)}
              </div>
            </div>
          </div>
          <button
            onClick={handleSubmitOrder}
            disabled={submitting || isBillLocked}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm"
          >
            {submitting ? 'Đang gửi...' : 'Đặt Món Ngay'}
          </button>
        </div>
      )}
    </div>
  );
}
