// ============================================================================
// EXPRESS APPLICATION FACTORY — QR SMART RESTAURANT
// Phục vụ REST API (/api/v1) và bản build Production của React Frontend (apps/web/dist)
// ============================================================================

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { apiRouter } from './modules/apiRouter.js';
import { errorHandler } from './middleware/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));

  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau ít giây.',
      },
    },
  });
  app.use('/api', limiter);

  app.use('/api/v1', apiRouter);

  // Phục vụ giao diện React đã build (Production trên máy chủ Windows 11 không cần chạy Vite dev server)
  const webDistPath = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistPath)) {
    app.use(express.static(webDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(webDistPath, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
