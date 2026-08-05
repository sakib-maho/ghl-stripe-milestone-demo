import { describe, expect, it } from 'vitest';
import { StripePaymentService, buildIdempotencyKey } from '../../src/services/stripe-payment.service';
import { createFakeStripeClient } from '../helpers/fake-stripe-client';

describe('buildIdempotencyKey', () => {
  it('is deterministic for the same client and appointment number', () => {
    expect(buildIdempotencyKey('client_abc', 4)).toBe('charge:client_abc:appointment:4');
    expect(buildIdempotencyKey('client_abc', 4)).toBe(buildIdempotencyKey('client_abc', 4));
  });

  it('differs across appointment numbers and clients', () => {
    expect(buildIdempotencyKey('client_abc', 4)).not.toBe(buildIdempotencyKey('client_abc', 5));
    expect(buildIdempotencyKey('client_abc', 4)).not.toBe(buildIdempotencyKey('client_xyz', 4));
  });
});

describe('StripePaymentService.chargeMilestone', () => {
  it('passes the deterministic idempotency key and metadata through to the Stripe client', async () => {
    const fakeStripeClient = createFakeStripeClient({ outcome: 'succeeded' });
    const service = new StripePaymentService(fakeStripeClient);

    await service.chargeMilestone({
      clientId: 'client_abc',
      stripeCustomerId: 'cus_test123',
      defaultPaymentMethodId: 'pm_card_visa',
      appointmentNumber: 4,
      webhookEventId: 'wh_1',
      amountCents: 150000,
      currency: 'usd',
    });

    expect(fakeStripeClient.createOffSessionPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: 'charge:client_abc:appointment:4',
        customerId: 'cus_test123',
        paymentMethodId: 'pm_card_visa',
        amountCents: 150000,
        currency: 'usd',
        metadata: {
          clientId: 'client_abc',
          appointmentNumber: '4',
          webhookEventId: 'wh_1',
        },
      }),
    );
  });
});
