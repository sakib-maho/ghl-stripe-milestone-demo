import { Router } from 'express';
import { createHealthController } from '../controllers/health.controller';
import type { AppContainer } from '../config/container';

export function buildHealthRouter(container: AppContainer): Router {
  const router = Router();
  router.get('/health', (req, res, next) => {
    createHealthController(container.prisma)(req, res).catch(next);
  });
  return router;
}
