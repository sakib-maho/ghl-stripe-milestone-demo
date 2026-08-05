import { z } from 'zod';

// NOTE: This shape is a simulated example of a GoHighLevel appointment milestone webhook.
// It is not derived from official GHL documentation and would need adjustment to match
// a real client's actual payload format.
export const ghlAppointmentMilestoneSchema = z.object({
  eventId: z.string().min(1),
  clientId: z.string().min(1),
  clientName: z.string().min(1),
  appointmentNumber: z.number().int().positive(),
  stripeCustomerId: z.string().min(1),
  timestamp: z.string().datetime(),
});

export type GhlAppointmentMilestonePayload = z.infer<typeof ghlAppointmentMilestoneSchema>;
