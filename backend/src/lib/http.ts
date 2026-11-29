import type { FastifyReply } from 'fastify';
import type { z } from 'zod';

/** Parse a request body against a zod schema; on failure send 400 and return null. */
export async function parseBody<T>(
  schema: z.ZodType<T>,
  body: unknown,
  reply: FastifyReply,
): Promise<T | null> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    await reply.code(400).send({
      error: 'invalid_body',
      details: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    });
    return null;
  }
  return result.data;
}

/** Egyptian mobile: 01 followed by 9 digits. */
export const egyptPhone = /^01\d{9}$/;
