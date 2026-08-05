import type { Client, Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

export class ClientRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findByExternalClientId(externalClientId: string, db: Db = this.prisma): Promise<Client | null> {
    return db.client.findUnique({ where: { externalClientId } });
  }

  findById(id: string, db: Db = this.prisma): Promise<Client | null> {
    return db.client.findUnique({ where: { id } });
  }

  updateAfterSuccess(clientId: string, newMilestone: number, db: Db = this.prisma): Promise<Client> {
    return db.client.update({
      where: { id: clientId },
      data: { latestSuccessfulMilestone: newMilestone },
    });
  }

  markPaymentHold(clientId: string, db: Db = this.prisma): Promise<Client> {
    return db.client.update({
      where: { id: clientId },
      data: { status: 'PAYMENT_HOLD' },
    });
  }
}
