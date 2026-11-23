// ============================================================================
// FRONTEND API CLIENT & SOCKET.IO CONNECTOR
// ============================================================================

import { io } from 'socket.io-client';

const API_BASE = '/api/v1';

export function getStoredStaffToken() {
  return localStorage.getItem('qr_staff_token') || '';
}

export function setStoredStaffAuth(token, user) {
  if (token) {
    localStorage.setItem('qr_staff_token', token);
    localStorage.setItem('qr_staff_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('qr_staff_token');
    localStorage.removeItem('qr_staff_user');
  }
}

export function getStoredStaffUser() {
  try {
    const raw = localStorage.getItem('qr_staff_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiRequest(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const staffToken = getStoredStaffToken();
  if (staffToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${staffToken}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const json = await response.json().catch(() => ({
    success: false,
    error: { message: 'Không thể đọc phản hồi từ máy chủ.' },
  }));

  if (!response.ok || json.success === false) {
    const err = new Error(json?.error?.message || 'Yêu cầu thất bại.');
    err.code = json?.error?.code || 'API_ERROR';
    err.details = json?.error?.details || null;
    err.status = response.status;
    throw err;
  }

  return json.data;
}

let socketInstance = null;

export function getSocket() {
  if (!socketInstance) {
    socketInstance = io('/', {
      transports: ['websocket', 'polling'],
    });
  }
  return socketInstance;
}
