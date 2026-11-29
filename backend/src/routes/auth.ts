import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.js';
import { signToken, requireAuth } from '../plugins/auth.js';
import { parseBody, egyptPhone } from '../lib/http.js';

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().regex(egyptPhone, 'invalid Egyptian mobile'),
  password: z.string().min(8).max(100),
  email: z.string().email().optional().or(z.literal('')),
});

const loginSchema = z.object({
  phone: z.string().regex(egyptPhone),
  password: z.string().min(1),
});

function publicUser(u: { _id: unknown; name: string; phone: string; email: string; role: string; addresses: unknown[] }) {
  return { id: String(u._id), name: u.name, phone: u.phone, email: u.email, role: u.role, addresses: u.addresses };
}

export function authRoutes(app: FastifyInstance) {
  app.post('/auth/register', async (req, reply) => {
    const body = await parseBody(registerSchema, req.body, reply);
    if (!body) return;
    const existing = await User.findOne({ phone: body.phone });
    if (existing) return reply.code(409).send({ error: 'phone_taken' });
    const user = await User.create({
      name: body.name,
      phone: body.phone,
      email: body.email ?? '',
      passwordHash: await bcrypt.hash(body.password, 10),
      role: 'customer',
    });
    return reply.code(201).send({ token: signToken(user, req.config), user: publicUser(user) });
  });

  app.post('/auth/login', async (req, reply) => {
    const body = await parseBody(loginSchema, req.body, reply);
    if (!body) return;
    const user = await User.findOne({ phone: body.phone });
    if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
      return reply.code(401).send({ error: 'bad_credentials' });
    }
    if (user.disabled) return reply.code(403).send({ error: 'account_disabled' });
    return { token: signToken(user, req.config), user: publicUser(user) };
  });

  app.get('/auth/me', { preHandler: requireAuth }, async (req) => {
    return { user: publicUser(req.user!) };
  });
}
