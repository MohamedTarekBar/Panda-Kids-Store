import type { FastifyInstance } from 'fastify';

/** Admin API - filled in by the admin port (see routes/admin/*.ts). */
export async function adminRoutes(app: FastifyInstance, env: Record<string, string>) {
  void app;
  void env;
}
