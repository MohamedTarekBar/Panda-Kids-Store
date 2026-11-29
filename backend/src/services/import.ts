import * as XLSX from 'xlsx';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';

export interface ImportResult {
  created: number;
  updated: number;
  errors: { row: number; error: string }[];
}

function slugify(text: string): string {
  return text
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{Letter}\p{Number}-]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Product Excel import. Expected columns (header row, Arabic or English):
 * name | price | oldPrice | stock | category | description | sku | images
 * Rows with a sku upsert (update when the sku exists, create otherwise);
 * rows without a sku always create.
 */
export async function importProductsFromExcel(buffer: Buffer): Promise<ImportResult> {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const result: ImportResult = { created: 0, updated: 0, errors: [] };
  let rowIndex = 1; // header is row 1
  for (const row of rows) {
    rowIndex += 1;
    try {
      const name = String(row.name ?? row['الاسم'] ?? '').trim();
      const price = Number(row.price ?? row['السعر']);
      if (!name) throw new Error('missing name');
      if (!Number.isFinite(price) || price < 0) throw new Error('invalid price');

      const oldPriceRaw = row.oldPrice ?? row['السعر قبل الخصم'] ?? '';
      const oldPrice = oldPriceRaw === '' ? null : Number(oldPriceRaw);
      if (oldPrice !== null && (!Number.isFinite(oldPrice) || oldPrice < 0)) throw new Error('invalid oldPrice');

      const stock = Math.max(0, Math.floor(Number(row.stock ?? row['المخزون'] ?? 0) || 0));
      const sku = String(row.sku ?? row['الكود'] ?? '').trim();
      const description = String(row.description ?? row['الوصف'] ?? '').trim();
      const categoryName = String(row.category ?? row['القسم'] ?? '').trim();
      const images = String(row.images ?? row['الصور'] ?? '')
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);

      let categoryId = null;
      if (categoryName) {
        categoryId = (await Category.findOneAndUpdate(
          { slug: slugify(categoryName) || categoryName },
          { $setOnInsert: { name: categoryName, slug: slugify(categoryName) || categoryName } },
          { upsert: true, new: true },
        ))._id;
      }

      let slug = slugify(name) || `product-${Date.now()}`;
      if (await Product.exists({ slug, ...(sku ? { sku: { $ne: sku } } : {}) })) {
        slug = `${slug}-${Math.random().toString(36).slice(2, 7)}`;
      }

      const data = { name, slug, sku, description, price, oldPrice, stock, images, category: categoryId, active: true };
      if (sku) {
        const existing = await Product.findOneAndUpdate({ sku }, { $set: data }, { new: true });
        if (existing) {
          result.updated += 1;
          continue;
        }
      }
      await Product.create(data);
      result.created += 1;
    } catch (err) {
      result.errors.push({ row: rowIndex, error: (err as Error).message });
    }
  }
  return result;
}
