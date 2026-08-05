import type { PaymentAttempt, Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

export interface CreatePaymentAttemptInput {
  clientId: string;
  webhookEventId: string;
  appointmentNumber: number;
  amount: number;
  currency: string;
  idempotencyKey: string;
}

export class PaymentAttemptRepository {
  constructor(private readonly prisma: PrismaClient) {}

  create(input: CreatePaymentAttemptInput, db: Db = this.prisma): Promise<PaymentAttempt> {
    return db.paymentAttempt.create({
      data: { ...input, status: 'PENDING' },
    });
  }

  findByStripePaymentIntentId(
    stripePaymentIntentId: string,
    db: Db = this.prisma,
  ): Promise<PaymentAttempt | null> {
    return db.paymentAttempt.findFirst({ where: { stripePaymentIntentId } });
  }

  findByIdempotencyKey(idempotencyKey: string, db: Db = this.prisma): Promise<PaymentAttempt | null> {
    return db.paymentAttempt.findUnique({ where: { idempotencyKey } });
  }

  // Guarded by `status: 'PENDING'` so this is a safe no-op if the synchronous confirm call
  // and the async Stripe reconciliation webhook race — whichever applies first wins.
  async markSucceededIfPending(
    id: string,
    stripePaymentIntentId: string,
    db: Db = this.prisma,
  ): Promise<boolean> {
    const result = await db.paymentAttempt.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'SUCCEEDED', stripePaymentIntentId },
    });
    return result.count > 0;
  }

  async markFailedIfPending(
    id: string,
    failure: { declineCode?: string; failureMessage?: string; stripePaymentIntentId?: string },
    db: Db = this.prisma,
  ): Promise<boolean> {
    const result = await db.paymentAttempt.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'FAILED',
        declineCode: failure.declineCode,
        failureMessage: failure.failureMessage,
        stripePaymentIntentId: failure.stripePaymentIntentId,
      },
    });
    return result.count > 0;
  }
}
