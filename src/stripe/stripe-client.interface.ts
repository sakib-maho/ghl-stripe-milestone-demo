import type { CreatePaymentIntentParams, PaymentIntentResult } from '../types/stripe.types';

export interface IStripeClient {
  createOffSessionPaymentIntent(params: CreatePaymentIntentParams): Promise<PaymentIntentResult>;
}
