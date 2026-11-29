import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import mongoose from 'mongoose';
import type { AppConfig } from './config.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { checkoutRoutes } from './routes/checkout.js';
import { webhookRoutes } from './routes/webhooks.js';
import { adminRoutes } from './routes/admin.js';

/**
 * Build the API. All versioned routes live under /api/v1; the health probes
 * are unversioned so load balancers never depend on an API version.
 */
export async function buildApp(config: AppConfig): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: { paths: ['req.headers.authorization', 'req.headers["x-signature"]'], censor: '[redacted]' },
    },
  });

  app.decorateRequest('config');
  app.addHook('onRequest', async (req) => {
    req.config = config;
  });

  await app.register(cors, { origin: true });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

  app.setErrorHandler((err: unknown, req, reply) => {
    req.log.error(err);
    const e = err as { statusCode?: number; message?: string };
    const status = e.statusCode && e.statusCode >= 400 ? e.statusCode : 500;
    void reply.code(status).send({ error: status === 500 ? 'internal_error' : e.message });
  });

  // Liveness: the process is up.
  app.get('/healthz', async () => ({ ok: true, service: 'panda-kids-store', time: new Date().toISOString() }));
  // Readiness: the database is connected (1 = connected).
  app.get('/readyz', async (_req, reply) => {
    const ready = mongoose.connection.readyState === 1;
    return reply.code(ready ? 200 : 503).send({ ok: ready, db: mongoose.connection.readyState });
  });

  await app.register(
    async (api) => {
      authRoutes(api);
      catalogRoutes(api);
      checkoutRoutes(api);
      webhookRoutes(api);
      adminRoutes(api);
    },
    { prefix: '/api/v1' },
  );

  return app;
}
