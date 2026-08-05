import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error';
import { logger } from '../utils/logger';

// Centralized error handler — must be registered last, after all routes.
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, detail: err.detail },
    });
    return;
  }

  logger.error('unhandled_error', {
    message: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
}
