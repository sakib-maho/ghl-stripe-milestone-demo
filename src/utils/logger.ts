type LogMeta = Record<string, unknown>;

function write(level: 'info' | 'warn' | 'error', event: string, meta?: LogMeta): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...meta,
  };
  // Structured JSON logging keeps audit trails greppable/parseable — good enough for a demo,
  // swap for pino/winston in a real deployment.
  // eslint-disable-next-line no-console
  console[level === 'info' ? 'log' : level](JSON.stringify(entry));
}

export const logger = {
  info: (event: string, meta?: LogMeta) => write('info', event, meta),
  warn: (event: string, meta?: LogMeta) => write('warn', event, meta),
  error: (event: string, meta?: LogMeta) => write('error', event, meta),
};
