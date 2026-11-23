// ============================================================================
// MIDDLEWARE XÁC THỰC & PHÂN QUYỀN (AUTHENTICATION & RBAC AUTHORIZATION)
// ============================================================================

import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { dbStore } from '../db/repository.js';

export class AppError extends Error {
  constructor(messageVi, statusCode = 400, errorCode = 'BAD_REQUEST', details = null) {
    super(messageVi);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
  }
}

export function signStaffToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      roleCode: user.roleCode,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

/**
 * Xác thực JWT của nhân viên / quản lý / chủ quán
 */
export function authenticateStaff(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      throw new AppError(
        'Vui lòng đăng nhập tài khoản nhân viên hoặc quản lý để thực hiện thao tác này.',
        401,
        'UNAUTHORIZED'
      );
    }

    const decoded = jwt.verify(token, env.JWT_SECRET);
    const liveUser = dbStore.state.users.find((u) => u.id === decoded.userId);
    if (!liveUser || !liveUser.isActive) {
      throw new AppError(
        'Tài khoản nhân viên không tồn tại hoặc đã bị khóa.',
        401,
        'USER_INACTIVE'
      );
    }

    req.user = {
      id: liveUser.id,
      username: liveUser.username,
      fullName: liveUser.fullName,
      roleCode: liveUser.roleCode,
    };
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    return next(
      new AppError(
        'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
        401,
        'INVALID_TOKEN'
      )
    );
  }
}

/**
 * Kiểm tra quyền theo danh sách Role cho phép
 */
export function requireRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Chưa xác thực người dùng.', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.roleCode)) {
      // Ghi nhận cảnh báo kiểm toán nếu cố tình truy cập trái phép
      dbStore.appendAuditLog(dbStore.state, {
        actionCode: 'UNAUTHORIZED_ROLE_ACCESS_BLOCKED',
        entityType: 'ENDPOINT',
        entityId: `${req.method} ${req.originalUrl}`,
        actorUserId: req.user.id,
        actorRole: req.user.roleCode,
        reasonVi: `Yêu cầu quyền [${allowedRoles.join(', ')}], nhưng tài khoản có quyền ${req.user.roleCode}`,
        ipAddress: req.ip || '127.0.0.1',
      });

      return next(
        new AppError(
          `Bạn không có quyền thực hiện thao tác này (Yêu cầu: ${allowedRoles.join(' hoặc ')}).`,
          403,
          'FORBIDDEN_ROLE'
        )
      );
    }
    next();
  };
}

/**
 * Middleware xử lý lỗi tập trung trả về thông điệp Tiếng Việt rõ ràng
 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.errorCode,
        message: err.message,
        details: err.details,
      },
    });
  }

  if (err?.name === 'ZodError') {
    const firstIssue = err.issues?.[0];
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: firstIssue?.message || 'Dữ liệu gửi lên không hợp lệ.',
        details: err.issues,
      },
    });
  }

  console.error('[API Error]:', err);
  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: err?.message || 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại.',
    },
  });
}
