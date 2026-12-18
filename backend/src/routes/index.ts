import { Express } from 'express';
import authRoutes from './auth';
import streamRoutes from './streams';
import userRoutes from './users';
import workspaceRoutes from './workspaces';
import vdoRoutes from './vdo';
import analyticsRoutes from './analytics';
import aiRoutes from './ai';
import livekitRoutes from './livekit';
import paymentsRoutes from './payments';
import watchPartyRoutes from './watchparty';
import stageRoutes from './stage';
import backstageRoutes from './backstage';
import destinationRoutes from './destinations';
import whipRoutes, { whepRouter } from './whip-whep';
import recordingRoutes from './recordings';
import embedRoutes from './embed';
import chatRoutes from './chat';
import discussionRoutes from './discussion';
import fanRoutes from './fans';
import pollRoutes from './polls';
import rtmpRoutes from './rtmp';
import { logger } from '../config/logger';

export function setupRoutes(app: Express): void {
  logger.info('Setting up API routes');

  app.use('/api/auth', authRoutes);
  app.use('/api/streams', streamRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/workspaces', workspaceRoutes);
  app.use('/api/vdo', vdoRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/livekit', livekitRoutes);
  app.use('/api/payments', paymentsRoutes);
  app.use('/api/watch-party', watchPartyRoutes);
  app.use('/api/stage', stageRoutes);
  app.use('/api/backstage', backstageRoutes);
  app.use('/api/destinations', destinationRoutes);
  app.use('/api/whip', whipRoutes);
  app.use('/api/whep', whepRouter);
  app.use('/api/recordings', recordingRoutes);
  app.use('/api/embed',      embedRoutes);
  app.use('/api/chat',       chatRoutes);
  app.use('/api/discussion', discussionRoutes);
  app.use('/api/fans',       fanRoutes);
  app.use('/api/polls',      pollRoutes);
  app.use('/api/rtmp',       rtmpRoutes);

  // 404 handler
  app.use('/api/*', (req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  logger.info('API routes configured successfully');
}
