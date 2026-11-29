import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Category } from '../models/Category.js';
import { Product, effectivePrice } from '../models/Product.js';
import { Review } from '../models/Review.js';
import { parseBody } from '../lib/http.js';
import { optionalAuth } from '../plugins/auth.js';

function publicProduct(p: {
  _id: unknown; name: string; slug: string; description: string; price: number;
  oldPrice?: number | null; images: string[]; stock: number; category?: unknown;
  allowedPaymentMethods?: string[];
}) {
  return {
    id: String(p._id),
    name: p.name,
    slug: p.slug,
    description: p.description,
    price: effectivePrice(p),
    oldPrice: p.oldPrice ?? null,
    images: p.images,
    inStock: p.stock > 0,
    stock: p.stock,
    category: p.category,
    allowedPaymentMethods: p.allowedPaymentMethods ?? [],
  };
}

const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  text: z.string().trim().max(1000).default(''),
  guestName: z.string().trim().max(100).default(''),
});

export function catalogRoutes(app: FastifyInstance) {
  app.get('/categories', async () => {
    const categories = await Category.find({ active: true }).sort({ order: 1, name: 1 }).lean();
    return { categories };
  });

  app.get('/products', async (req) => {
    const q = req.query as { category?: string; q?: string; page?: string; limit?: string };
    const filter: Record<string, unknown> = { active: true };
    if (q.category) {
      const category = await Category.findOne({ slug: q.category }).lean();
      if (!category) return { products: [], total: 0, page: 1, pages: 0 };
      filter.category = category._id;
    }
    if (q.q) filter.$text = { $search: q.q };
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(48, Math.max(1, Number(q.limit) || 24));
    const [docs, total] = await Promise.all([
      Product.find(filter).populate('category', 'name slug').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Product.countDocuments(filter),
    ]);
    return { products: docs.map(publicProduct), total, page, pages: Math.ceil(total / limit) };
  });

  app.get('/products/:slug', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const product = await Product.findOne({ slug, active: true }).populate('category', 'name slug').lean();
    if (!product) return reply.code(404).send({ error: 'not_found' });
    const reviews = await Review.find({ product: product._id, approved: true }).sort({ createdAt: -1 }).limit(50).lean();
    return { product: publicProduct(product), reviews };
  });

  app.post('/products/:slug/reviews', { preHandler: optionalAuth }, async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const body = await parseBody(reviewSchema, req.body, reply);
    if (!body) return;
    const product = await Product.findOne({ slug, active: true }).lean();
    if (!product) return reply.code(404).send({ error: 'not_found' });
    if (!req.user && !body.guestName) return reply.code(400).send({ error: 'name_required' });
    const review = await Review.create({
      product: product._id,
      user: req.user?._id ?? null,
      guestName: req.user ? '' : body.guestName,
      rating: body.rating,
      text: body.text,
      approved: false, // reviews appear after admin approval
    });
    return reply.code(201).send({ id: String(review._id), status: 'pending_approval' });
  });
}
