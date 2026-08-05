import Stripe from 'stripe';
import type { IStripeClient } from './stripe-client.interface';
import type { CreatePaymentIntentParams, PaymentIntentResult } from '../types/stripe.types';

export class StripeClient implements IStripeClient {
  private readonly stripe: Stripe;

  constructor(secretKey: string) {
    this.stripe = new Stripe(secretKey);
  }

  async createOffSessionPaymentIntent(
    params: CreatePaymentIntentParams,
  ): Promise<PaymentIntentResult> {
    try {
      const paymentIntent = await this.stripe.paymentIntents.create(
        {
          customer: params.customerId,
          payment_method: params.paymentMethodId,
          amount: params.amountCents,
          currency: params.currency,
          off_session: true,
          confirm: true,
          metadata: {
            clientId: params.metadata.clientId,
            appointmentNumber: params.metadata.appointmentNumber,
            webhookEventId: params.metadata.webhookEventId,
          },
        },
        { idempotencyKey: params.idempotencyKey },
      );

      if (paymentIntent.status === 'succeeded') {
        return { outcome: 'succeeded', paymentIntentId: paymentIntent.id };
      }

      // Any non-succeeded terminal state (e.g. requires_action) is treated as a failure
      // for this demo — off-session charges that require further action can't be
      // auto-completed without the customer present.
      return {
        outcome: 'other_error',
        paymentIntentId: paymentIntent.id,
        failureMessage: `Unexpected PaymentIntent status: ${paymentIntent.status}`,
      };
    } catch (error) {
      if (error instanceof Stripe.errors.StripeCardError) {
        return {
          outcome: 'card_error',
          paymentIntentId: error.payment_intent?.id,
          declineCode: error.decline_code ?? undefined,
          errorCode: error.code ?? undefined,
          failureMessage: error.message,
        };
      }
      if (error instanceof Stripe.errors.StripeError) {
        return {
          outcome: 'other_error',
          errorCode: error.code ?? undefined,
          failureMessage: error.message,
        };
      }
      throw error;
    }
  }
}
