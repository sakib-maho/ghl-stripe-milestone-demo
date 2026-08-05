import type { Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';

export function createHealthController(prisma: PrismaClient) {
  return async function health(_req: Request, res: Response): Promise<void> {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ok', db: 'ok', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'error', db: 'error', timestamp: new Date().toISOString() });
    }
  };
}
