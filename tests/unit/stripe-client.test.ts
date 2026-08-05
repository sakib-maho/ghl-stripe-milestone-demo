import { beforeEach, describe, expect, it, vi } from 'vitest';

const createMock = vi.fn();

vi.mock('stripe', () => {
  class FakeStripeCardError extends Error {
    code = 'card_declined';
    decline_code = 'insufficient_funds';
    payment_intent = { id: 'pi_failed_1' };
  }
  class FakeStripeError extends Error {
    code = 'api_error';
  }
  class FakeStripe {
    paymentIntents = { create: createMock };
    static errors = {
      StripeCardError: FakeStripeCardError,
      StripeError: FakeStripeError,
    };
  }
  return { default: FakeStripe, __FakeStripeCardError: FakeStripeCardError };
});

import { StripeClient } from '../../src/stripe/stripe-client';

describe('StripeClient.createOffSessionPaymentIntent', () => {
  beforeEach(() => {
    createMock.mockReset();
  });

  it('maps a successful PaymentIntent to a succeeded outcome', async () => {
    createMock.mockResolvedValue({ id: 'pi_ok_1', status: 'succeeded' });
    const client = new StripeClient('sk_test_fake');

    const result = await client.createOffSessionPaymentIntent({
      customerId: 'cus_1',
      paymentMethodId: 'pm_1',
      amountCents: 1000,
      currency: 'usd',
      idempotencyKey: 'charge:client_1:appointment:4',
      metadata: { clientId: 'client_1', appointmentNumber: '4', webhookEventId: 'wh_1' },
    });

    expect(result).toEqual({ outcome: 'succeeded', paymentIntentId: 'pi_ok_1' });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ off_session: true, confirm: true }),
      { idempotencyKey: 'charge:client_1:appointment:4' },
    );
  });

  it('extracts decline code, error code, message, and PaymentIntent id from a card error', async () => {
    const stripeModule = (await import('stripe')) as unknown as {
      __FakeStripeCardError: new (message: string) => Error;
    };
    const cardError = new stripeModule.__FakeStripeCardError('Your card has insufficient funds.');
    createMock.mockRejectedValue(cardError);
    const client = new StripeClient('sk_test_fake');

    const result = await client.createOffSessionPaymentIntent({
      customerId: 'cus_1',
      paymentMethodId: 'pm_1',
      amountCents: 1000,
      currency: 'usd',
      idempotencyKey: 'charge:client_1:appointment:4',
      metadata: { clientId: 'client_1', appointmentNumber: '4', webhookEventId: 'wh_1' },
    });

    expect(result).toEqual({
      outcome: 'card_error',
      paymentIntentId: 'pi_failed_1',
      declineCode: 'insufficient_funds',
      errorCode: 'card_declined',
      failureMessage: 'Your card has insufficient funds.',
    });
  });
});
