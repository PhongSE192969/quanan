// ============================================================================
// SERVER ENTRY POINT — WINDOWS 11 SELF-HOSTED NODE.JS + SOCKET.IO SERVER
// ============================================================================

import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { dbStore } from './db/repository.js';
import { socketHub } from './realtime/socketHub.js';

async function bootstrap() {
  const dbStatus = await dbStore.initDatabaseConnection();
  const app = createApp();
  const httpServer = http.createServer(app);

  socketHub.init(httpServer);

  httpServer.listen(env.PORT, env.HOST, () => {
    console.log('====================================================================');
    console.log('🚀 HỆ THỐNG QUẢN LÝ NHÀ HÀNG THÔNG MINH QR (QR SMART RESTAURANT)');
    console.log(`📡 Máy chủ đang chạy tại: http://localhost:${env.PORT}`);
    console.log(`🗄️  Chế độ Cơ sở dữ liệu: ${dbStatus.mode}`);
    console.log(`ℹ️  Trạng thái Supabase:  ${dbStatus.message}`);
    console.log('====================================================================');
  });
}

bootstrap().catch((err) => {
  console.error('❌ Lỗi khởi động máy chủ:', err);
  process.exit(1);
});
