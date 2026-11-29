// Shared helpers for the admin API port (the live console calls these exact paths).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { authRole, can, type StaffAuth } from '../../lib/live.js';

export type Env = Record<string, string>;

export const json = (reply: FastifyReply, data: unknown, status = 200, extra: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries(extra)) reply.header(k, v);
  reply.header('Cache-Control', extra['Cache-Control'] || 'no-store');
  return reply.status(status).send(data);
};

/** The signed-in staff member, or null. */
export const auth = (req: FastifyRequest, env: Env): Promise<StaffAuth | null> => authRole(req, env.ADMIN_PASSWORD || '');

/** Owner only (settings, money, staff). */
export async function owner(req: FastifyRequest, env: Env): Promise<StaffAuth | null> {
  const a = await auth(req, env);
  return a && a.role === 'owner' ? a : null;
}

/** Any staff role allowed in `area` ('products' | 'orders' | 'any'). */
export async function area(req: FastifyRequest, env: Env, which: 'products' | 'orders' | 'any'): Promise<StaffAuth | null> {
  const a = await auth(req, env);
  return can(a, which) ? a : null;
}

/** Vendors read the catalogue but never write it. */
export async function writer(req: FastifyRequest, env: Env, which: 'products' | 'orders'): Promise<StaffAuth | null> {
  const a = await area(req, env, which);
  return a && a.role !== 'vendor' ? a : null;
}

export const clip = (v: unknown, n = 120) => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, n);

/** Body as JSON, or null when it is not a JSON object (the caller answers 400). */
export async function body(req: FastifyRequest): Promise<Record<string, any> | null> {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  return b as Record<string, any>;
}

export const query = (req: FastifyRequest) => (req.query ?? {}) as Record<string, any>;
export const qid = (req: FastifyRequest): number => Number(query(req).id) || 0;
export const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
