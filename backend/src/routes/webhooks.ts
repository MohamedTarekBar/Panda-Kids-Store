import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Order } from '../models/Order.js';
import { parseBody } from '../lib/http.js';
import { syncStock } from '../services/stock.js';
import { orderStillFits } from '../services/holds.js';
import type { PaymentWebhookPayload } from '../services/payments/provider.js';

const webhookSchema = z.object({
  orderNumber: z.string().min(1),
  status: z.enum(['paid', 'failed']),
  providerRef: z.string().optional(),
});

/** Shared handler for a provider "payment succeeded" signal. Idempotent. */
async function markPaid(orderNumber: string, providerRef: string | undefined, by: string) {
  const order = await Order.findOne({ number: orderNumber });
  if (!order) return { status: 404 as const };
  if (order.payment.status === 'paid') return { status: 200 as const, order, already: true };

  // Late payment after the hold expired: re-check the lines still fit
  // (everyone else's holds excluded). Shortage is flagged by the deduction.
  const fits = await orderStillFits(String(order._id));
  order.payment.status = 'paid';
  if (providerRef) order.payment.providerRef = providerRef;
  order.timeline.push({ status: 'paid', by, note: fits ? '' : 'دفع متأخر بعد انتهاء مهلة الحجز' });
  await order.save();

  // Online rule: stock moves when payment succeeds (atomic, idempotent).
  const result = await syncStock(String(order._id), by);
  return { status: 200 as const, order, already: false, stock: result };
}

export function webhookRoutes(app: FastifyInstance) {
  // Provider webhook (card / Fawry / valU). Shared-secret authenticated.
  app.post('/webhooks/payments/:method', async (req, reply) => {
    const signature = req.headers['x-signature'];
    if (signature !== req.config.paymentWebhookSecret) {
      return reply.code(401).send({ error: 'bad_signature' });
    }
    const body = await parseBody(webhookSchema, req.body, reply);
    if (!body) return;
    const payload = body as PaymentWebhookPayload;
    if (payload.status === 'failed') {
      const order = await Order.findOne({ number: payload.orderNumber });
      if (order && order.payment.status !== 'paid') {
        order.payment.status = 'failed';
        order.timeline.push({ status: 'payment_failed', by: 'webhook' });
        await order.save();
      }
      return { ok: true };
    }
    const result = await markPaid(payload.orderNumber, payload.providerRef, 'webhook');
    if (result.status === 404) return reply.code(404).send({ error: 'not_found' });
    return { ok: true, already: result.already ?? false };
  });

  // Demo gateway callback (development only): the local demo payment page
  // posts here to simulate the provider webhook. Disabled in production.
  app.post('/dev/demo-pay/:number', async (req, reply) => {
    if (req.config.nodeEnv === 'production') return reply.code(404).send({ error: 'not_found' });
    const { number } = req.params as { number: string };
    const body = await parseBody(z.object({ result: z.enum(['paid', 'failed']) }), req.body, reply);
    if (!body) return;
    if (body.result === 'failed') {
      const order = await Order.findOne({ number });
      if (order && order.payment.status !== 'paid') {
        order.payment.status = 'failed';
        order.timeline.push({ status: 'payment_failed', by: 'demo' });
        await order.save();
      }
      return { ok: true };
    }
    const result = await markPaid(number, `demo-${Date.now()}`, 'demo');
    if (result.status === 404) return reply.code(404).send({ error: 'not_found' });
    return { ok: true, order: { number: result.order.number, payment: result.order.payment, status: result.order.status } };
  });
}
