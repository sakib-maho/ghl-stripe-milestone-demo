export interface CreatePaymentIntentParams {
  customerId: string;
  paymentMethodId: string;
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  metadata: {
    clientId: string;
    appointmentNumber: string;
    webhookEventId: string;
  };
}

export type PaymentIntentOutcome = 'succeeded' | 'card_error' | 'other_error';

export interface PaymentIntentResult {
  outcome: PaymentIntentOutcome;
  paymentIntentId?: string;
  declineCode?: string;
  errorCode?: string;
  failureMessage?: string;
}
