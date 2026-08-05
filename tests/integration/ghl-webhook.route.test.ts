import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { env } from '../../src/config/env';
import { testPrisma } from '../setup';
import { buildTestApp } from '../helpers/build-test-app';
import { createFakeStripeClient } from '../helpers/fake-stripe-client';

const SECRET = env.GHL_WEBHOOK_SECRET;
const WEBHOOK_PATH = '/webhooks/ghl/appointment-milestone';

function basePayload(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    eventId: 'evt_ghl_123',
    clientId: 'client_001',
    clientName: 'John Smith',
    appointmentNumber: 4,
    stripeCustomerId: 'cus_test123',
    timestamp: '2026-08-05T00:00:00.000Z',
    ...overrides,
  };
}

async function seedClient(overrides: Partial<Record<string, unknown>> = {}) {
  return testPrisma.client.create({
    data: {
      externalClientId: 'client_001',
      clientName: 'John Smith',
      stripeCustomerId: 'cus_test123',
      defaultPaymentMethodId: 'pm_card_visa',
      latestSuccessfulMilestone: 0,
      status: 'ACTIVE',
      ...overrides,
    },
  });
}

describe('POST /webhooks/ghl/appointment-milestone', () => {
  beforeEach(async () => {
    await seedClient();
  });

  it('charges on a valid appointment 4 webhook and records success', async () => {
    const { app } = buildTestApp(createFakeStripeClient({ outcome: 'succeeded' }));

    const res = await request(app)
      .post(WEBHOOK_PATH)
      .set('x-webhook-secret', SECRET)
      .send(basePayload());

    expect(res.status).toBe(202);
    expect(res.body.status).toBe('SUCCEEDED');

    const client = await testPrisma.client.findUniqueOrThrow({ where: { externalClientId: 'client_001' } });
    expect(client.latestSuccessfulMilestone).toBe(4);

    const attempt = await testPrisma.paymentAttempt.findFirstOrThrow();
    expect(attempt.status).toBe('SUCCEEDED');
    expect(attempt.idempotencyKey).toBe(`charge:${client.id}:appointment:4`);
  });

  it('treats a duplicate eventId as a no-op duplicate', async () => {
    const { app } = buildTestApp();

    const first = await request(app).post(WEBHOOK_PATH).set('x-webhook-secret', SECRET).send(basePayload());
    expect(first.status).toBe(202);

    const second = await request(app).post(WEBHOOK_PATH).set('x-webhook-secret', SECRET).send(basePayload());
    expect(second.status).toBe(200);
    expect(second.body.status).toBe('DUPLICATE');

    const attempts = await testPrisma.paymentAttempt.findMany();
    expect(attempts).toHaveLength(1);
  });

  it('treats a duplicate clientId+appointmentNumber (different eventId) as a duplicate', async () => {
    const { app } = buildTestApp();

    const first = await request(app).post(WEBHOOK_PATH).set('x-webhook-secret', SECRET).send(basePayload());
    expect(first.status).toBe(202);

    const second = await request(app)
      .post(WEBHOOK_PATH)
      .set('x-webhook-secret', SECRET)
      .send(basePayload({ eventId: 'evt_ghl_different' }));

    expect(second.status).toBe(200);
    expect(second.body.status).toBe('DUPLICATE');

    const attempts = await testPrisma.paymentAttempt.findMany();
    expect(attempts).toHaveLength(1);
  });

  it('rejects requests with an invalid shared secret', async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post(WEBHOOK_PATH)
      .set('x-webhook-secret', 'wrong-secret')
      .send(basePayload());

    expect(res.status).toBe(401);
  });

  it('rejects an invalid payload', async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post(WEBHOOK_PATH)
      .set('x-webhook-secret', SECRET)
      .send({ eventId: 'evt_1' }); // missing required fields

    expect(res.status).toBe(422);
  });

  it('marks an appointment number lower than the latest successful milestone as out of order', async () => {
    await testPrisma.client.update({
      where: { externalClientId: 'client_001' },
      data: { latestSuccessfulMilestone: 5 },
    });
    const { app } = buildTestApp();

    const res = await request(app)
      .post(WEBHOOK_PATH)
      .set('x-webhook-secret', SECRET)
      .send(basePayload({ appointmentNumber: 4 }));

    expect(res.status).toBe(409);
    expect(res.body.status).toBe('OUT_OF_ORDER');
  });

  it('marks a skipped milestone as requiring review and does not charge', async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post(WEBHOOK_PATH)
      .set('x-webhook-secret', SECRET)
      .send(basePayload({ eventId: 'evt_skip', appointmentNumber: 6 }));

    expect(res.status).toBe(409);
    expect(res.body.status).toBe('REQUIRES_REVIEW');

    const attempts = await testPrisma.paymentAttempt.findMany();
    expect(attempts).toHaveLength(0);
  });

  it('records a declined Stripe payment, places the client on hold, and notifies', async () => {
    const { app, notificationService } = buildTestApp(
      createFakeStripeClient({
        outcome: 'card_error',
        declineCode: 'insufficient_funds',
        failureMessage: 'Your card has insufficient funds.',
      }),
    );

    const res = await request(app).post(WEBHOOK_PATH).set('x-webhook-secret', SECRET).send(basePayload());

    expect(res.status).toBe(202);
    expect(res.body.status).toBe('FAILED');

    const client = await testPrisma.client.findUniqueOrThrow({ where: { externalClientId: 'client_001' } });
    expect(client.status).toBe('PAYMENT_HOLD');
    expect(client.latestSuccessfulMilestone).toBe(0);

    const attempt = await testPrisma.paymentAttempt.findFirstOrThrow();
    expect(attempt.status).toBe('FAILED');
    expect(attempt.declineCode).toBe('insufficient_funds');

    expect(notificationService.notifyPaymentFailure).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: client.id, declineCode: 'insufficient_funds' }),
    );
  });

  it('does not create two payment attempts for two concurrent duplicate requests', async () => {
    const fakeStripeClient = createFakeStripeClient({ outcome: 'succeeded' });
    const { app } = buildTestApp(fakeStripeClient);

    const [first, second] = await Promise.all([
      request(app).post(WEBHOOK_PATH).set('x-webhook-secret', SECRET).send(basePayload()),
      request(app).post(WEBHOOK_PATH).set('x-webhook-secret', SECRET).send(basePayload()),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 202]);

    const attempts = await testPrisma.paymentAttempt.findMany();
    expect(attempts).toHaveLength(1);
    expect(fakeStripeClient.createOffSessionPaymentIntent).toHaveBeenCalledTimes(1);
  });
});
