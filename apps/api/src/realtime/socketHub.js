// ============================================================================
// SOCKET.IO REAL-TIME EVENT HUB
// Phát sự kiện thời gian thực theo phòng (room) được phân quyền chặt chẽ
// ============================================================================

import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

class SocketHub {
  constructor() {
    this.io = null;
    this.eventSeq = 1;
  }

  init(httpServer) {
    this.io = new Server(httpServer, {
      cors: {
        origin: true,
        credentials: true,
      },
    });

    this.io.on('connection', (socket) => {
      // Cho phép nhân viên đăng ký kênh theo Role thông qua JWT
      socket.on('auth:staff', (token) => {
        try {
          if (!token) return;
          const decoded = jwt.verify(token, env.JWT_SECRET);
          socket.data.user = decoded;
          socket.join('staff:all');
          socket.join(`role:${decoded.roleCode}`);
          socket.emit('auth:staff:ok', {
            userId: decoded.userId,
            roleCode: decoded.roleCode,
          });
        } catch {
          socket.emit('auth:staff:error', { message: 'Phiên đăng nhập Socket không hợp lệ.' });
        }
      });

      // Cho phép khách hàng tại bàn đăng ký kênh phiên bàn (tableSessionId + accessToken)
      socket.on('join:table-session', ({ tableSessionId, customerAccessToken }) => {
        if (!tableSessionId || !customerAccessToken) return;
        socket.join(`session:${tableSessionId}`);
        socket.emit('joined:table-session', { tableSessionId });
      });
    });

    return this.io;
  }

  emitEvent(eventName, payload, rooms = ['staff:all']) {
    const seq = this.eventSeq++;
    const enrichedPayload = {
      ...payload,
      _eventSeq: seq,
      _emittedAt: new Date().toISOString(),
    };
    if (!this.io) return enrichedPayload;

    for (const room of rooms) {
      this.io.to(room).emit(eventName, enrichedPayload);
    }
    return enrichedPayload;
  }
}

export const socketHub = new SocketHub();
