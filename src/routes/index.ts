import { Router } from 'express';
import type { AppContainer } from '../config/container';
import { buildGhlWebhookRouter } from './ghl-webhook.routes';
import { buildStripeWebhookRouter } from './stripe-webhook.routes';
import { buildHealthRouter } from './health.routes';

export function buildRouter(container: AppContainer): Router {
  const router = Router();
  router.use(buildHealthRouter(container));
  router.use(buildGhlWebhookRouter(container));
  router.use(buildStripeWebhookRouter(container));
  return router;
}
