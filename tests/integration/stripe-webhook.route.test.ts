import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { testPrisma } from '../setup';
import { buildTestApp } from '../helpers/build-test-app';
import { buildIdempotencyKey } from '../../src/services/stripe-payment.service';

// The signature check itself is exercised implicitly (a real secret/signature pair is hard to
// fabricate in a unit test); here we stub Stripe's constructEvent to focus on this route's
// actual job: idempotent reconciliation of PaymentIntent webhook events against our DB.
vi.mock('stripe', () => {
  class FakeStripeError extends Error {}
  class FakeStripe {
    webhooks = {
      constructEvent: (rawBody: Buffer) => JSON.parse(rawBody.toString()),
    };
    static errors = {
      StripeCardError: FakeStripeError,
      StripeError: FakeStripeError,
    };
  }
  return { default: FakeStripe };
});

const STRIPE_WEBHOOK_PATH = '/webhooks/stripe';

function stripeEvent(type: string, paymentIntent: Record<string, unknown>) {
  return { id: 'evt_stripe_1', type, data: { object: paymentIntent } };
}

async function seedClientAndPendingAttempt() {
  const client = await testPrisma.client.create({
    data: {
      externalClientId: 'client_001',
      clientName: 'John Smith',
      stripeCustomerId: 'cus_test123',
      defaultPaymentMethodId: 'pm_card_visa',
      latestSuccessfulMilestone: 3,
      status: 'ACTIVE',
    },
  });
  const webhookEvent = await testPrisma.webhookEvent.create({
    data: {
      externalEventId: 'evt_ghl_123',
      clientId: client.id,
      appointmentNumber: 4,
      rawPayload: {},
      status: 'PROCESSING',
    },
  });
  const idempotencyKey = buildIdempotencyKey(client.id, 4);
  const paymentAttempt = await testPrisma.paymentAttempt.create({
    data: {
      clientId: client.id,
      webhookEventId: webhookEvent.id,
      appointmentNumber: 4,
      amount: 150000,
      currency: 'usd',
      idempotencyKey,
      status: 'PENDING',
    },
  });
  return { client, webhookEvent, paymentAttempt, idempotencyKey };
}

describe('POST /webhooks/stripe', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reconciles a payment_intent.succeeded event that crashed before the sync write landed', async () => {
    const { app } = buildTestApp();
    const { client, paymentAttempt, idempotencyKey } = await seedClientAndPendingAttempt();

    const res = await request(app)
      .post(STRIPE_WEBHOOK_PATH)
      .set('stripe-signature', 'test-signature')
      .set('Content-Type', 'application/json')
      .send(
        JSON.stringify(
          stripeEvent('payment_intent.succeeded', {
            id: 'pi_reconciled_1',
            metadata: { clientId: client.id, appointmentNumber: '4' },
          }),
        ),
      );

    expect(res.status).toBe(200);
    expect(res.body.handled).toBe(true);

    const updatedAttempt = await testPrisma.paymentAttempt.findUniqueOrThrow({
      where: { id: paymentAttempt.id },
    });
    expect(updatedAttempt.status).toBe('SUCCEEDED');
    expect(updatedAttempt.stripePaymentIntentId).toBe('pi_reconciled_1');
    expect(updatedAttempt.idempotencyKey).toBe(idempotencyKey);

    const updatedClient = await testPrisma.client.findUniqueOrThrow({ where: { id: client.id } });
    expect(updatedClient.latestSuccessfulMilestone).toBe(4);
  });

  it('is idempotent when the same succeeded event is delivered twice', async () => {
    const { app } = buildTestApp();
    const { client, paymentAttempt } = await seedClientAndPendingAttempt();

    const payload = JSON.stringify(
      stripeEvent('payment_intent.succeeded', {
        id: 'pi_reconciled_2',
        metadata: { clientId: client.id, appointmentNumber: '4' },
      }),
    );

    const first = await request(app)
      .post(STRIPE_WEBHOOK_PATH)
      .set('stripe-signature', 'test-signature')
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(first.status).toBe(200);
    expect(first.body.handled).toBe(true);

    const second = await request(app)
      .post(STRIPE_WEBHOOK_PATH)
      .set('stripe-signature', 'test-signature')
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(second.status).toBe(200);
    expect(second.body.alreadyReconciled).toBe(true);

    const finalAttempt = await testPrisma.paymentAttempt.findUniqueOrThrow({
      where: { id: paymentAttempt.id },
    });
    expect(finalAttempt.status).toBe('SUCCEEDED');

    const finalClient = await testPrisma.client.findUniqueOrThrow({ where: { id: client.id } });
    expect(finalClient.latestSuccessfulMilestone).toBe(4);
  });
});
