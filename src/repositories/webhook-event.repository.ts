import { Prisma, type PrismaClient, type WebhookEvent, type WebhookEventStatus } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

export interface ClaimWebhookEventInput {
  externalEventId: string;
  clientId: string;
  appointmentNumber: number;
  rawPayload: Prisma.InputJsonValue;
}

export type ClaimResult =
  | { claimed: true; webhookEvent: WebhookEvent }
  | { claimed: false; reason: 'DUPLICATE_EVENT_ID' | 'DUPLICATE_APPOINTMENT' };

// Prisma's unique constraint on externalEventId (and on clientId+appointmentNumber) is what
// makes this insert double as a concurrency-safe claim/lock: only one concurrent caller can
// ever succeed for the same event or the same client+appointment pair.
const DUPLICATE_ERROR_CODE = 'P2002';

export class WebhookEventRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async claim(input: ClaimWebhookEventInput, db: Db = this.prisma): Promise<ClaimResult> {
    try {
      const webhookEvent = await db.webhookEvent.create({
        data: {
          externalEventId: input.externalEventId,
          clientId: input.clientId,
          appointmentNumber: input.appointmentNumber,
          rawPayload: input.rawPayload,
          status: 'RECEIVED',
        },
      });
      return { claimed: true, webhookEvent };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === DUPLICATE_ERROR_CODE) {
        const target = (error.meta?.target as string[] | undefined) ?? [];
        const reason = target.includes('externalEventId')
          ? ('DUPLICATE_EVENT_ID' as const)
          : ('DUPLICATE_APPOINTMENT' as const);
        return { claimed: false, reason };
      }
      throw error;
    }
  }

  findByExternalEventId(externalEventId: string, db: Db = this.prisma): Promise<WebhookEvent | null> {
    return db.webhookEvent.findUnique({ where: { externalEventId } });
  }

  markStatus(
    id: string,
    status: WebhookEventStatus,
    failureReason?: string,
    db: Db = this.prisma,
  ): Promise<WebhookEvent> {
    return db.webhookEvent.update({
      where: { id },
      data: { status, failureReason, processedAt: new Date() },
    });
  }
}
