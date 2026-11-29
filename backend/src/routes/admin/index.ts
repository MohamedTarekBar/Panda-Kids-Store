import type { FastifyInstance } from 'fastify';
import type { Env } from './_shared.js';
import { authRoutes } from './auth.js';
import { storefrontRoutes } from './storefront.js';
import { dashboardRoutes } from './dashboard.js';
import { ordersAdminRoutes } from './orders.js';

/** The admin console API: same paths and shapes as the live store's functions/api/admin/*. */
export async function adminRoutes(app: FastifyInstance, env: Env) {
  await authRoutes(app, env);
  await storefrontRoutes(app, env);
  await dashboardRoutes(app, env);
  await ordersAdminRoutes(app, env);
}
