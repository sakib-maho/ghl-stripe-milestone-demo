import express, { type Express } from 'express';
import type { AppContainer } from './config/container';
import { buildRouter } from './routes';
import { errorHandler } from './middleware/error-handler.middleware';

export function createApp(container: AppContainer): Express {
  const app = express();

  // The Stripe webhook route needs the raw body for signature verification, so JSON parsing
  // is applied to everything except that one path (see routes/stripe-webhook.routes.ts).
  app.use((req, res, next) => {
    if (req.path === '/webhooks/stripe') {
      next();
      return;
    }
    express.json()(req, res, next);
  });

  app.use(buildRouter(container));

  app.use(errorHandler);

  return app;
}
