import type { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import type { AppConfig } from '../config.js';
import { User, type UserDoc, type UserRole } from '../models/User.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: UserDoc | null;
    config: AppConfig;
  }
}

export function signToken(user: UserDoc, config: AppConfig): string {
  return jwt.sign({ sub: String(user._id), role: user.role, name: user.name }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  } as jwt.SignOptions);
}

/** Attach req.user when a valid Bearer token is present; never rejects. */
export async function optionalAuth(req: FastifyRequest): Promise<void> {
  req.user = null;
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return;
  try {
    const payload = jwt.verify(token, req.config.jwtSecret) as { sub: string };
    const user = await User.findById(payload.sub);
    if (user && !user.disabled) req.user = user;
  } catch {
    req.user = null;
  }
}

/** 401 unless a signed-in user is attached. */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  await optionalAuth(req);
  if (!req.user) {
    await reply.code(401).send({ error: 'login_required' });
  }
}

/** 401/403 unless the user has one of the given staff roles. */
export function requireRole(...roles: UserRole[]) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await optionalAuth(req);
    if (!req.user) {
      await reply.code(401).send({ error: 'login_required' });
      return;
    }
    if (!roles.includes(req.user.role as UserRole)) {
      await reply.code(403).send({ error: 'forbidden' });
    }
  };
}

export const STAFF_ROLES: UserRole[] = ['support', 'admin', 'owner'];
