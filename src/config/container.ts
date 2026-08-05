import { PrismaClient } from '@prisma/client';
import { env, type Env } from './env';
import { StripeClient } from '../stripe/stripe-client';
import { StripeWebhookVerifier } from '../stripe/stripe-webhook-verifier';
import { ConsoleNotificationService, type INotificationService } from '../services/notification.service';
import { StripePaymentService } from '../services/stripe-payment.service';
import { PaymentReconciliationService } from '../services/payment-reconciliation.service';
import { GhlWebhookService } from '../services/ghl-webhook.service';
import { ClientRepository } from '../repositories/client.repository';
import { PaymentAttemptRepository } from '../repositories/payment-attempt.repository';
import type { IStripeClient } from '../stripe/stripe-client.interface';

export interface AppContainer {
  env: Env;
  prisma: PrismaClient;
  clientRepository: ClientRepository;
  paymentAttemptRepository: PaymentAttemptRepository;
  stripeWebhookVerifier: StripeWebhookVerifier;
  notificationService: INotificationService;
  stripePaymentService: StripePaymentService;
  paymentReconciliationService: PaymentReconciliationService;
  ghlWebhookService: GhlWebhookService;
}

export interface ContainerOverrides {
  prisma?: PrismaClient;
  stripeClient?: IStripeClient;
  notificationService?: INotificationService;
}

// Manual composition root — deliberately not using a DI framework for a project this size.
// Tests call this with `overrides` to inject fakes for Stripe and notifications.
export function buildContainer(overrides: ContainerOverrides = {}): AppContainer {
  const prisma = overrides.prisma ?? new PrismaClient();
  const stripeClient: IStripeClient = overrides.stripeClient ?? new StripeClient(env.STRIPE_SECRET_KEY);
  const notificationService: INotificationService =
    overrides.notificationService ?? new ConsoleNotificationService();

  const clientRepository = new ClientRepository(prisma);
  const paymentAttemptRepository = new PaymentAttemptRepository(prisma);

  const stripeWebhookVerifier = new StripeWebhookVerifier(env.STRIPE_SECRET_KEY, env.STRIPE_WEBHOOK_SECRET);
  const stripePaymentService = new StripePaymentService(stripeClient);
  const paymentReconciliationService = new PaymentReconciliationService(prisma, notificationService);

  const ghlWebhookService = new GhlWebhookService(prisma, stripePaymentService, paymentReconciliationService, {
    defaultChargeAmountCents: env.DEFAULT_CHARGE_AMOUNT_CENTS,
    defaultCurrency: env.DEFAULT_CURRENCY,
    firstChargeAppointmentNumber: env.FIRST_CHARGE_APPOINTMENT_NUMBER,
  });

  return {
    env,
    prisma,
    clientRepository,
    paymentAttemptRepository,
    stripeWebhookVerifier,
    notificationService,
    stripePaymentService,
    paymentReconciliationService,
    ghlWebhookService,
  };
}
