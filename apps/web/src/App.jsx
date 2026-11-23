import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import CustomerOrderPage from './pages/CustomerOrderPage.jsx';
import StaffLoginPage from './pages/StaffLoginPage.jsx';
import ManagementDashboardPage from './pages/ManagementDashboardPage.jsx';
import { getStoredStaffUser } from './api/client.js';

export default function App() {
  const [staffUser, setStaffUser] = useState(() => getStoredStaffUser());

  return (
    <BrowserRouter>
      <Routes>
        {/* Giao diện Khách hàng quét mã QR tại bàn (Không cần tài khoản) */}
        <Route path="/m/table/:tableCode" element={<CustomerOrderPage />} />

        {/* Giao diện Đăng nhập Nhân viên / Bếp / Quản lý / Chủ quán */}
        <Route
          path="/login"
          element={<StaffLoginPage onLoginSuccess={(u) => setStaffUser(u)} />}
        />

        {/* Giao diện Quản trị & Vận hành nhà hàng */}
        <Route
          path="/admin"
          element={
            staffUser ? (
              <ManagementDashboardPage
                user={staffUser}
                onLogout={() => setStaffUser(null)}
              />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />

        {/* Mặc định chuyển hướng về trang đăng nhập & điều hướng nhanh */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
