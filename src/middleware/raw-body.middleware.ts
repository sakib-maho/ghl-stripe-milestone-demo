import express from 'express';

// Stripe signature verification needs the exact raw request bytes, so this route must be
// mounted with express.raw() instead of the global express.json() parser.
export const rawBodyParser = express.raw({ type: 'application/json' });
