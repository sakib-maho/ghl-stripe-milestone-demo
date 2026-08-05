import { logger } from '../utils/logger';
import type { PaymentFailureNotificationPayload } from '../types/notification.types';

export interface INotificationService {
  notifyPaymentFailure(payload: PaymentFailureNotificationPayload): Promise<void>;
}

// Demo-only implementation: logs a structured "alert" instead of sending a real email/SMS.
// The interface is designed so a real provider (SendGrid, AWS SES, Slack webhook, etc.) can
// be dropped in later without touching any calling code.
export class ConsoleNotificationService implements INotificationService {
  async notifyPaymentFailure(payload: PaymentFailureNotificationPayload): Promise<void> {
    logger.error('internal_notification.payment_failure', {
      channel: 'console-mock',
      ...payload,
    });
    await Promise.resolve();
  }
}
