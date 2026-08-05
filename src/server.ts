import { env } from './config/env';
import { buildContainer } from './config/container';
import { createApp } from './app';
import { logger } from './utils/logger';

const container = buildContainer();
const app = createApp(container);

app.listen(env.PORT, () => {
  logger.info('server.started', { port: env.PORT, env: env.NODE_ENV });
});
