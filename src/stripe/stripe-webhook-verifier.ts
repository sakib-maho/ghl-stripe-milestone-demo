import Stripe from 'stripe';
import { UnauthorizedError } from '../errors/app-error';

export class StripeWebhookVerifier {
  private readonly stripe: Stripe;
  private readonly webhookSecret: string;

  constructor(secretKey: string, webhookSecret: string) {
    this.stripe = new Stripe(secretKey);
    this.webhookSecret = webhookSecret;
  }

  verify(rawBody: Buffer, signature: string | string[] | undefined): Stripe.Event {
    if (!signature || Array.isArray(signature)) {
      throw new UnauthorizedError('Missing or invalid Stripe-Signature header');
    }
    try {
      return this.stripe.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    } catch (error) {
      throw new UnauthorizedError(
        `Stripe webhook signature verification failed: ${(error as Error).message}`,
      );
    }
  }
}
