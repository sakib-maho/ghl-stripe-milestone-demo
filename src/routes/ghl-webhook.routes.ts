import { Router } from 'express';
import { verifyGhlSecret } from '../middleware/webhook-auth.middleware';
import { validateBody } from '../middleware/validate-body.middleware';
import { ghlAppointmentMilestoneSchema } from '../schemas/ghl-webhook.schema';
import { createGhlWebhookController } from '../controllers/ghl-webhook.controller';
import type { AppContainer } from '../config/container';

export function buildGhlWebhookRouter(container: AppContainer): Router {
  const router = Router();
  const controller = createGhlWebhookController(container.ghlWebhookService);

  router.post(
    '/webhooks/ghl/appointment-milestone',
    verifyGhlSecret(container.env.GHL_WEBHOOK_SECRET),
    validateBody(ghlAppointmentMilestoneSchema),
    (req, res, next) => {
      controller(req, res).catch(next);
    },
  );

  return router;
}
