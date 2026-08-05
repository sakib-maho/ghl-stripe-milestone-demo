import 'dotenv/config';
import { afterAll, beforeEach } from 'vitest';
import { PrismaClient } from '@prisma/client';

export const testPrisma = new PrismaClient();

beforeEach(async () => {
  await testPrisma.$executeRawUnsafe(
    'TRUNCATE TABLE "PaymentAttempt", "WebhookEvent", "Client" RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  await testPrisma.$disconnect();
});
