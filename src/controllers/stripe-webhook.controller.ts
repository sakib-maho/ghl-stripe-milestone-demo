import type { Request, Response } from 'express';
import type Stripe from 'stripe';
import type { StripeWebhookVerifier } from '../stripe/stripe-webhook-verifier';
import type { PaymentAttemptRepository } from '../repositories/payment-attempt.repository';
import type { ClientRepository } from '../repositories/client.repository';
import type { PaymentReconciliationService } from '../services/payment-reconciliation.service';
import type { PaymentIntentResult } from '../types/stripe.types';
import { buildIdempotencyKey } from '../services/stripe-payment.service';
import { logger } from '../utils/logger';

const HANDLED_EVENT_TYPES = new Set(['payment_intent.succeeded', 'payment_intent.payment_failed']);

export function createStripeWebhookController(
  verifier: StripeWebhookVerifier,
  paymentAttemptRepository: PaymentAttemptRepository,
  clientRepository: ClientRepository,
  reconciliationService: PaymentReconciliationService,
) {
  return async function handleStripeWebhook(req: Request, res: Response): Promise<void> {
    const event = verifier.verify(req.body as Buffer, req.header('stripe-signature'));

    if (!HANDLED_EVENT_TYPES.has(event.type)) {
      res.status(200).json({ received: true, handled: false });
      return;
    }

    const paymentIntent = event.data.object as Stripe.PaymentIntent;
    let paymentAttempt = await paymentAttemptRepository.findByStripePaymentIntentId(paymentIntent.id);

    if (!paymentAttempt) {
      // The synchronous confirm() call may have crashed after Stripe processed the charge but
      // before the PaymentIntent id was persisted — fall back to the deterministic idempotency
      // key (derived from metadata written at PaymentIntent creation) to find the pending attempt.
      const { clientId, appointmentNumber } = paymentIntent.metadata as {
        clientId?: string;
        appointmentNumber?: string;
      };
      if (clientId && appointmentNumber) {
        paymentAttempt = await paymentAttemptRepository.findByIdempotencyKey(
          buildIdempotencyKey(clientId, Number(appointmentNumber)),
        );
      }
    }

    if (!paymentAttempt) {
      // Nothing to reconcile — this PaymentIntent isn't one this demo's synchronous flow
      // created yet (e.g. webhook arrived before the attempt was persisted). Safe to accept.
      logger.info('stripe_webhook.no_matching_payment_attempt', { paymentIntentId: paymentIntent.id });
      res.status(200).json({ received: true, handled: false });
      return;
    }

    if (paymentAttempt.status !== 'PENDING') {
      // Synchronous confirm() already reconciled this attempt — idempotent no-op.
      res.status(200).json({ received: true, handled: false, alreadyReconciled: true });
      return;
    }

    const client = await clientRepository.findById(paymentAttempt.clientId);
    const clientName = client?.clientName ?? 'unknown';

    const result: PaymentIntentResult =
      event.type === 'payment_intent.succeeded'
        ? { outcome: 'succeeded', paymentIntentId: paymentIntent.id }
        : {
            outcome: 'card_error',
            paymentIntentId: paymentIntent.id,
            declineCode: paymentIntent.last_payment_error?.decline_code ?? undefined,
            errorCode: paymentIntent.last_payment_error?.code ?? undefined,
            failureMessage: paymentIntent.last_payment_error?.message ?? 'Payment failed',
          };

    const outcome = await reconciliationService.applyPaymentResult({
      paymentAttemptId: paymentAttempt.id,
      webhookEventId: paymentAttempt.webhookEventId,
      clientId: paymentAttempt.clientId,
      clientName,
      appointmentNumber: paymentAttempt.appointmentNumber,
      amount: paymentAttempt.amount,
      currency: paymentAttempt.currency,
      result,
    });

    res.status(200).json({ received: true, handled: true, outcome });
  };
}
