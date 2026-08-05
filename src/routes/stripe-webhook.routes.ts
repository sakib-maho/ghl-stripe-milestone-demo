import { Router } from 'express';
import { rawBodyParser } from '../middleware/raw-body.middleware';
import { createStripeWebhookController } from '../controllers/stripe-webhook.controller';
import type { AppContainer } from '../config/container';

export function buildStripeWebhookRouter(container: AppContainer): Router {
  const router = Router();
  const controller = createStripeWebhookController(
    container.stripeWebhookVerifier,
    container.paymentAttemptRepository,
    container.clientRepository,
    container.paymentReconciliationService,
  );

  router.post('/webhooks/stripe', rawBodyParser, (req, res, next) => {
    controller(req, res).catch(next);
  });

  return router;
}
