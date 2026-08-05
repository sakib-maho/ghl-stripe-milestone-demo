import { vi } from 'vitest';
import type { IStripeClient } from '../../src/stripe/stripe-client.interface';
import type { CreatePaymentIntentParams, PaymentIntentResult } from '../../src/types/stripe.types';

export interface FakeStripeClient extends IStripeClient {
  createOffSessionPaymentIntent: ReturnType<
    typeof vi.fn<(params: CreatePaymentIntentParams) => Promise<PaymentIntentResult>>
  >;
}

let counter = 0;

export function createFakeStripeClient(
  result: PaymentIntentResult = { outcome: 'succeeded' },
): FakeStripeClient {
  return {
    createOffSessionPaymentIntent: vi.fn(async () => {
      counter += 1;
      return result.paymentIntentId ? result : { ...result, paymentIntentId: `pi_fake_${counter}` };
    }),
  };
}
