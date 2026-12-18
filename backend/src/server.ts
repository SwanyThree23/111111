import { closeOrphanedViewerSessions } from './services/viewer-sessions';
import 'dotenv/config';
import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { PrismaClient } from '@prisma/client';
import { setupRoutes } from './routes/index';
import { setupWebSocket } from './websocket';
import { startWorkers } from './workers';
import { logger } from './config/logger';
import { streamManager } from './services/stream-manager';

export const prisma = new PrismaClient();
export const app = express();
export const server = http.createServer(app);
export const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3001;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// Middleware
app.use(helmet());
app.use(cors({ origin: FRONTEND_URL, credentials: true }));
app.use(express.json({ limit: '10mb' }));

// Behind a reverse proxy, trust it so rate limits key on the real client IP
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
}

// nginx-rtmp hooks post urlencoded forms; internal, token-protected, not rate limited
app.use('/api/rtmp', express.urlencoded({ extended: false, limit: '16kb' }));
app.use('/api/rtmp', (req, res, next) => (req.method === 'POST' ? next() : res.status(404).end()));

// Rate limiting on /api (dashboard polls frequently, so the general limit is generous)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT) || 3000,
  skip: (req) => req.path.startsWith('/rtmp/'),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api', apiLimiter);
// Brute-force protection for credential endpoints
app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT) || 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later.' },
}));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), uptime: process.uptime() });
});

// Setup routes, websocket, workers
setupRoutes(app);
setupWebSocket(wss);
startWorkers();
closeOrphanedViewerSessions();
streamManager.reconcile().catch((e) => logger.error('Stream reconcile failed', e));

// Start server
server.listen(PORT, () => {
  logger.info(`SwanyThree backend listening on port ${PORT}`);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  await prisma.$disconnect();
  server.close(() => process.exit(0));
});

process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});
