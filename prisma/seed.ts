import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Dev-only seed script — creates one sample client so the webhook endpoint can be exercised
// with `curl` right after setup. Replace the Stripe fields with a real test-mode customer
// and payment method (see README "Stripe test-mode setup") before sending a real charge.
async function main() {
  const client = await prisma.client.upsert({
    where: { externalClientId: 'client_001' },
    update: {},
    create: {
      externalClientId: 'client_001',
      clientName: 'John Smith',
      stripeCustomerId: 'cus_test123',
      defaultPaymentMethodId: 'pm_card_visa',
      latestSuccessfulMilestone: 3,
      status: 'ACTIVE',
    },
  });

  // eslint-disable-next-line no-console
  console.log('Seeded sample client:', client);
}

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
