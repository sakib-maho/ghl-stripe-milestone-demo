import type { PrismaClient } from '@prisma/client';
import { ClientRepository } from '../repositories/client.repository';
import { WebhookEventRepository } from '../repositories/webhook-event.repository';
import { PaymentAttemptRepository } from '../repositories/payment-attempt.repository';
import { evaluateMilestone } from './milestone.service';
import { buildIdempotencyKey, StripePaymentService } from './stripe-payment.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import type { GhlAppointmentMilestonePayload } from '../schemas/ghl-webhook.schema';
import { ValidationError } from '../errors/app-error';
import { logger } from '../utils/logger';

export interface WebhookOutcome {
  httpStatus: number;
  status: string;
  detail?: string;
}

export interface GhlWebhookServiceConfig {
  defaultChargeAmountCents: number;
  defaultCurrency: string;
  firstChargeAppointmentNumber: number;
}

export class GhlWebhookService {
  private readonly clientRepository: ClientRepository;
  private readonly webhookEventRepository: WebhookEventRepository;
  private readonly paymentAttemptRepository: PaymentAttemptRepository;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly stripePaymentService: StripePaymentService,
    private readonly reconciliationService: PaymentReconciliationService,
    private readonly config: GhlWebhookServiceConfig,
  ) {
    this.clientRepository = new ClientRepository(prisma);
    this.webhookEventRepository = new WebhookEventRepository(prisma);
    this.paymentAttemptRepository = new PaymentAttemptRepository(prisma);
  }

  async handleAppointmentMilestone(
    payload: GhlAppointmentMilestonePayload,
  ): Promise<WebhookOutcome> {
    const client = await this.clientRepository.findByExternalClientId(payload.clientId);
    if (!client) {
      throw new ValidationError(`Unknown clientId: ${payload.clientId}`);
    }

    // The insert-as-claim happens inside its own transaction so the unique constraints on
    // externalEventId and (clientId, appointmentNumber) act as a concurrency-safe lock —
    // whichever concurrent request wins this insert is the only one that proceeds to Stripe.
    const claimResult = await this.prisma.$transaction((tx) =>
      this.webhookEventRepository.claim(
        {
          externalEventId: payload.eventId,
          clientId: client.id,
          appointmentNumber: payload.appointmentNumber,
          rawPayload: payload,
        },
        tx,
      ),
    );

    if (!claimResult.claimed) {
      logger.info('webhook.duplicate', { reason: claimResult.reason, eventId: payload.eventId });
      return { httpStatus: 200, status: 'DUPLICATE', detail: claimResult.reason };
    }

    const webhookEvent = claimResult.webhookEvent;

    const decision = evaluateMilestone(
      client.latestSuccessfulMilestone,
      payload.appointmentNumber,
      this.config.firstChargeAppointmentNumber,
    );

    if (decision === 'IGNORED_BELOW_THRESHOLD') {
      await this.webhookEventRepository.markStatus(webhookEvent.id, 'RECEIVED');
      return { httpStatus: 202, status: 'IGNORED_BELOW_THRESHOLD' };
    }

    if (decision === 'OUT_OF_ORDER') {
      await this.webhookEventRepository.markStatus(
        webhookEvent.id,
        'OUT_OF_ORDER',
        `appointmentNumber ${payload.appointmentNumber} <= latestSuccessfulMilestone ${client.latestSuccessfulMilestone}`,
      );
      return { httpStatus: 409, status: 'OUT_OF_ORDER' };
    }

    if (decision === 'REQUIRES_REVIEW') {
      await this.webhookEventRepository.markStatus(
        webhookEvent.id,
        'REQUIRES_REVIEW',
        `appointmentNumber ${payload.appointmentNumber} skips expected milestone ${client.latestSuccessfulMilestone + 1}`,
      );
      return { httpStatus: 409, status: 'REQUIRES_REVIEW' };
    }

    // decision === 'CHARGE'
    await this.webhookEventRepository.markStatus(webhookEvent.id, 'PROCESSING');

    const idempotencyKey = buildIdempotencyKey(client.id, payload.appointmentNumber);
    const paymentAttempt = await this.paymentAttemptRepository.create({
      clientId: client.id,
      webhookEventId: webhookEvent.id,
      appointmentNumber: payload.appointmentNumber,
      amount: this.config.defaultChargeAmountCents,
      currency: this.config.defaultCurrency,
      idempotencyKey,
    });

    const result = await this.stripePaymentService.chargeMilestone({
      clientId: client.id,
      stripeCustomerId: client.stripeCustomerId,
      defaultPaymentMethodId: client.defaultPaymentMethodId,
      appointmentNumber: payload.appointmentNumber,
      webhookEventId: webhookEvent.id,
      amountCents: this.config.defaultChargeAmountCents,
      currency: this.config.defaultCurrency,
    });

    await this.reconciliationService.applyPaymentResult({
      paymentAttemptId: paymentAttempt.id,
      webhookEventId: webhookEvent.id,
      clientId: client.id,
      clientName: client.clientName,
      appointmentNumber: payload.appointmentNumber,
      amount: this.config.defaultChargeAmountCents,
      currency: this.config.defaultCurrency,
      result,
    });

    return {
      httpStatus: 202,
      status: result.outcome === 'succeeded' ? 'SUCCEEDED' : 'FAILED',
    };
  }
}
