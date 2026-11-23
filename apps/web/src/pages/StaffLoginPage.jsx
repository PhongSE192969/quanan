// ============================================================================
// TRANG ĐĂNG NHẬP NHÂN VIÊN, BẾP, QUẢN LÝ & CHỦ NHÀ HÀNG (100% TIẾNG VIỆT)
// ============================================================================

import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Utensils, Lock, User, QrCode, ShieldCheck, ArrowRight } from 'lucide-react';
import { ROLE_LABELS_VI } from '@qr-restaurant/shared';
import { apiRequest, setStoredStaffAuth } from '../api/client.js';

const DEMO_ACCOUNTS = [
  { username: 'chuquan', password: 'Owner@123', role: 'OWNER', label: 'Chủ nhà hàng (Toàn quyền + Đổi TK Ngân hàng)' },
  { username: 'quanly', password: 'Manager@123', role: 'MANAGER', label: 'Quản lý (Thực đơn, Ca, Duyệt đối soát & VietQR)' },
  { username: 'thungan', password: 'Cashier@123', role: 'CASHIER_STAFF', label: 'Thu ngân / Phục vụ (Xác nhận bàn, Thu tiền mặt)' },
  { username: 'bep', password: 'Kitchen@123', role: 'KITCHEN_STAFF', label: 'Bếp trưởng (Màn hình KDS chế biến & Báo hết món)' },
];

export default function StaffLoginPage({ onLoginSuccess }) {
  const [username, setUsername] = useState('chuquan');
  const [password, setPassword] = useState('Owner@123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      setStoredStaffAuth(res.token, res.user);
      if (onLoginSuccess) onLoginSuccess(res.user);
      navigate('/admin');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (acc) => {
    setUsername(acc.username);
    setPassword(acc.password);
    setError('');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-amber-950 flex items-center justify-center p-4">
      <div className="max-w-4xl w-full grid md:grid-cols-2 bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
        {/* Cột trái: Giới thiệu hệ thống & Truy cập nhanh QR Khách hàng */}
        <div className="bg-gradient-to-br from-amber-700 to-orange-800 text-white p-8 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 bg-white/15 px-3 py-1.5 rounded-full text-xs font-semibold">
              <Utensils className="w-4 h-4 text-amber-200" />
              <span>QR Smart Restaurant Vietnam</span>
            </div>
            <h1 className="text-2xl font-extrabold leading-tight">
              Hệ Thống Quản Lý Nhà Hàng, Đặt Món QR & Đối Soát Tiền Mặt 3 Bước
            </h1>
            <p className="text-xs text-amber-100 leading-relaxed">
              Giải pháp minh bạch tài chính dành cho nhà hàng vừa và nhỏ tại Việt Nam:
              Khai báo tiền mặt khách đưa → Nhân viên xác nhận thực thu → Đối soát két tiền cuối ca & Chuyển khoản VietQR.
            </p>
          </div>

          <div className="space-y-3 pt-6 border-t border-white/20 mt-6">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-200">
              Trải nghiệm giao diện khách quét QR tại bàn:
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/m/table/A01?k=qrtok_a01_8f9e2d1c"
                className="p-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold flex items-center justify-between transition"
              >
                <span className="flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-amber-200" />
                  Bàn A01 (350.000 ₫)
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                to="/m/table/A02?k=qrtok_a02_7b6a5c4d"
                className="p-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold flex items-center justify-between transition"
              >
                <span className="flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-amber-200" />
                  Bàn A02 (Đang nấu)
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Cột phải: Form đăng nhập nhân viên */}
        <div className="p-8 space-y-5">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">
              Đăng Nhập Quản Trị & Vận Hành
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Dành cho Chủ quán, Quản lý, Thu ngân, Phục vụ và Nhân viên Bếp
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Tên đăng nhập
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-amber-600 focus:outline-none"
                  placeholder="Nhập tên đăng nhập..."
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-amber-600 focus:outline-none"
                  placeholder="Nhập mật khẩu..."
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow-md transition"
            >
              {loading ? 'Đang xác thực...' : 'Đăng Nhập Hệ Thống'}
            </button>
          </form>

          {/* Chọn nhanh tài khoản mẫu kiểm thử theo từng vai trò */}
          <div className="pt-4 border-t border-slate-100 space-y-2">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
              Chọn nhanh tài khoản mẫu kiểm thử (4 Vai trò):
            </div>
            <div className="space-y-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => quickFill(acc)}
                  className={`w-full text-left p-2.5 rounded-xl border text-xs transition flex items-center justify-between ${
                    username === acc.username
                      ? 'border-amber-600 bg-amber-50/70 text-amber-950 font-semibold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div>
                    <span className="font-bold">{ROLE_LABELS_VI[acc.role]}</span>{' '}
                    <span className="text-slate-500">({acc.username})</span>
                    <div className="text-[11px] text-slate-500">{acc.label}</div>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 bg-white border border-slate-200 rounded-md font-mono">
                    Chọn
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
