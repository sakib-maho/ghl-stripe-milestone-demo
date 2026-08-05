import type { PrismaClient } from '@prisma/client';
import type { PaymentIntentResult } from '../types/stripe.types';
import { ClientRepository } from '../repositories/client.repository';
import { PaymentAttemptRepository } from '../repositories/payment-attempt.repository';
import { WebhookEventRepository } from '../repositories/webhook-event.repository';
import type { INotificationService } from './notification.service';
import { logger } from '../utils/logger';

export interface ReconcilePaymentInput {
  paymentAttemptId: string;
  webhookEventId: string;
  clientId: string;
  clientName: string;
  appointmentNumber: number;
  amount: number;
  currency: string;
  result: PaymentIntentResult;
}

// Shared by both the synchronous off-session confirm call (ghl-webhook.service.ts) and the
// async Stripe webhook reconciliation path (stripe-webhook.controller.ts). Whichever call
// site reaches this first wins — the underlying repository updates are guarded by
// `WHERE status = 'PENDING'`, so a second call for the same PaymentAttempt is a safe no-op.
export class PaymentReconciliationService {
  private readonly clientRepository: ClientRepository;
  private readonly paymentAttemptRepository: PaymentAttemptRepository;
  private readonly webhookEventRepository: WebhookEventRepository;

  constructor(
    prisma: PrismaClient,
    private readonly notificationService: INotificationService,
  ) {
    this.clientRepository = new ClientRepository(prisma);
    this.paymentAttemptRepository = new PaymentAttemptRepository(prisma);
    this.webhookEventRepository = new WebhookEventRepository(prisma);
  }

  async applyPaymentResult(input: ReconcilePaymentInput): Promise<'applied' | 'already_applied'> {
    if (input.result.outcome === 'succeeded') {
      const applied = await this.paymentAttemptRepository.markSucceededIfPending(
        input.paymentAttemptId,
        input.result.paymentIntentId ?? '',
      );
      if (!applied) return 'already_applied';

      await this.webhookEventRepository.markStatus(input.webhookEventId, 'SUCCEEDED');
      await this.clientRepository.updateAfterSuccess(input.clientId, input.appointmentNumber);

      logger.info('payment.succeeded', {
        clientId: input.clientId,
        appointmentNumber: input.appointmentNumber,
        paymentIntentId: input.result.paymentIntentId,
      });
      return 'applied';
    }

    const failureMessage = input.result.failureMessage ?? 'Payment failed';
    const applied = await this.paymentAttemptRepository.markFailedIfPending(input.paymentAttemptId, {
      declineCode: input.result.declineCode,
      failureMessage,
      stripePaymentIntentId: input.result.paymentIntentId,
    });
    if (!applied) return 'already_applied';

    await this.webhookEventRepository.markStatus(input.webhookEventId, 'FAILED', failureMessage);
    await this.clientRepository.markPaymentHold(input.clientId);

    logger.error('payment.failed', {
      clientId: input.clientId,
      appointmentNumber: input.appointmentNumber,
      declineCode: input.result.declineCode,
      failureMessage,
    });

    await this.notificationService.notifyPaymentFailure({
      clientId: input.clientId,
      clientName: input.clientName,
      appointmentNumber: input.appointmentNumber,
      amount: input.amount,
      currency: input.currency,
      declineReason: failureMessage,
      declineCode: input.result.declineCode,
      timestamp: new Date().toISOString(),
    });

    return 'applied';
  }
}
