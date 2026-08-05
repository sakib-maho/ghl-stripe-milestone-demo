import type { IStripeClient } from '../stripe/stripe-client.interface';
import type { PaymentIntentResult } from '../types/stripe.types';

export interface ChargeMilestoneParams {
  clientId: string;
  stripeCustomerId: string;
  defaultPaymentMethodId: string;
  appointmentNumber: number;
  webhookEventId: string;
  amountCents: number;
  currency: string;
}

// Builds the deterministic idempotency key expected across the whole system: any two calls
// for the same client + appointment number always produce the same key, so Stripe itself
// will refuse to double-charge even if the DB-level claim were somehow bypassed.
export function buildIdempotencyKey(clientId: string, appointmentNumber: number): string {
  return `charge:${clientId}:appointment:${appointmentNumber}`;
}

export class StripePaymentService {
  constructor(private readonly stripeClient: IStripeClient) {}

  async chargeMilestone(params: ChargeMilestoneParams): Promise<PaymentIntentResult> {
    const idempotencyKey = buildIdempotencyKey(params.clientId, params.appointmentNumber);

    return this.stripeClient.createOffSessionPaymentIntent({
      customerId: params.stripeCustomerId,
      paymentMethodId: params.defaultPaymentMethodId,
      amountCents: params.amountCents,
      currency: params.currency,
      idempotencyKey,
      metadata: {
        clientId: params.clientId,
        appointmentNumber: String(params.appointmentNumber),
        webhookEventId: params.webhookEventId,
      },
    });
  }
}
