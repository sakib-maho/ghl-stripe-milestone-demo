import type { Request, Response } from 'express';
import type { GhlWebhookService } from '../services/ghl-webhook.service';
import type { GhlAppointmentMilestonePayload } from '../schemas/ghl-webhook.schema';

export function createGhlWebhookController(ghlWebhookService: GhlWebhookService) {
  return async function handleAppointmentMilestone(req: Request, res: Response): Promise<void> {
    const payload = req.body as GhlAppointmentMilestonePayload;
    const outcome = await ghlWebhookService.handleAppointmentMilestone(payload);
    res.status(outcome.httpStatus).json({ status: outcome.status, detail: outcome.detail });
  };
}
