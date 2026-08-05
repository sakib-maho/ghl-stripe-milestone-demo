import { timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/app-error';

function safeCompare(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

export function verifyGhlSecret(expectedSecret: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const provided = req.header('x-webhook-secret');
    if (!provided || !safeCompare(provided, expectedSecret)) {
      throw new UnauthorizedError('Invalid or missing x-webhook-secret header');
    }
    next();
  };
}
