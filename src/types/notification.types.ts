export interface PaymentFailureNotificationPayload {
  clientId: string;
  clientName: string;
  appointmentNumber: number;
  amount: number;
  currency: string;
  declineReason: string;
  declineCode?: string;
  timestamp: string;
}
