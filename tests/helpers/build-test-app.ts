import { vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../src/app';
import { buildContainer, type AppContainer } from '../../src/config/container';
import type { IStripeClient } from '../../src/stripe/stripe-client.interface';
import type { INotificationService } from '../../src/services/notification.service';
import { testPrisma } from '../setup';
import { createFakeStripeClient } from './fake-stripe-client';

export interface TestAppHandles {
  app: Express;
  container: AppContainer;
  notificationService: INotificationService & { notifyPaymentFailure: ReturnType<typeof vi.fn> };
}

export function buildTestApp(stripeClient?: IStripeClient): TestAppHandles {
  const notificationService = {
    notifyPaymentFailure: vi.fn(async () => undefined),
  };

  const container = buildContainer({
    prisma: testPrisma,
    stripeClient: stripeClient ?? createFakeStripeClient(),
    notificationService,
  });

  return { app: createApp(container), container, notificationService };
}
