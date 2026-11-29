import mongoose from 'mongoose';

mongoose.set('autoIndex', false); // indexes are owned by migrations
import bcrypt from 'bcryptjs';
import { loadConfig } from './config.js';
import { migrateUp } from './migrations/runner.js';
import { User } from './models/User.js';
import { Category } from './models/Category.js';
import { Product } from './models/Product.js';
import { Coupon } from './models/Coupon.js';
import { ShippingZone } from './models/ShippingZone.js';

/** Seed an empty database with an admin, demo catalog and the WELCOME10 coupon. */
export async function seed(config = loadConfig()): Promise<void> {
  await mongoose.connect(config.mongodbUri);
  await migrateUp((m) => console.log(m));

  const admin = await User.findOneAndUpdate(
    { phone: config.seedAdminPhone },
    {
      $setOnInsert: {
        name: 'مدير المتجر',
        phone: config.seedAdminPhone,
        passwordHash: await bcrypt.hash(config.seedAdminPassword, 10),
        role: 'owner',
      },
    },
    { upsert: true, new: true },
  );

  const categories = await Promise.all(
    [
      { name: 'ألعاب أولادي', slug: 'boys-toys', order: 1 },
      { name: 'ألعاب بناتي', slug: 'girls-toys', order: 2 },
      { name: 'مستلزمات الأطفال', slug: 'kids-supplies', order: 3 },
    ].map((c) => Category.findOneAndUpdate({ slug: c.slug }, { $setOnInsert: c }, { upsert: true, new: true })),
  );

  if ((await Product.countDocuments()) === 0) {
    await Product.insertMany([
      { name: 'بولدوزر أطفال كبير', slug: 'bulldozer-toy', sku: 'TOY-001', description: 'بولدوزر أصفر كبير بذراع متحركة، خامة آمنة للأطفال.', price: 450, oldPrice: 550, stock: 12, category: categories[0]._id, images: [] },
      { name: 'مجموعة مكعبات بناء 120 قطعة', slug: 'building-blocks-120', sku: 'TOY-002', description: 'مكعبات ملونة آمنة تنمي المهارات الحركية.', price: 320, stock: 25, category: categories[0]._id, images: [] },
      { name: 'دمية دب باندا قطيفة 40 سم', slug: 'panda-plush-40', sku: 'TOY-003', description: 'دب باندا ناعم بحجم 40 سم.', price: 280, oldPrice: 350, stock: 30, category: categories[1]._id, images: [] },
      { name: 'مطبخ أطفال متكامل بالأصوات', slug: 'kids-kitchen', sku: 'TOY-004', description: 'مطبخ لعب مع إكسسوارات وأصوات واقعية.', price: 1200, oldPrice: 1450, stock: 5, category: categories[1]._id, images: [] },
      { name: 'حقيبة ظهر أطفال باندا', slug: 'panda-backpack', sku: 'SUP-001', description: 'حقيبة ظهر خفيفة بتصميم باندا للحضانة والمدرسة.', price: 390, stock: 18, category: categories[2]._id, images: [] },
      { name: 'طقم أطباق طعام أطفال سيليكون', slug: 'silicone-feeding-set', sku: 'SUP-002', description: 'طقم سيليكون آمن للأطعمة: طبق، كوب، ملعقة.', price: 210, stock: 40, category: categories[2]._id, images: [] },
    ]);
  }

  await Coupon.findOneAndUpdate(
    { code: 'WELCOME10' },
    {
      $setOnInsert: {
        code: 'WELCOME10',
        kind: 'percent',
        value: 10,
        maxDiscount: 50,
        audience: 'new',
        perCustomer: 1,
        active: true,
      },
    },
    { upsert: true },
  );

  await ShippingZone.findOneAndUpdate(
    { governorate: 'القاهرة' },
    { $setOnInsert: { governorate: 'القاهرة', fee: 50, active: true } },
    { upsert: true },
  );
  await ShippingZone.findOneAndUpdate(
    { governorate: 'الجيزة' },
    { $setOnInsert: { governorate: 'الجيزة', fee: 50, active: true } },
    { upsert: true },
  );

  console.log(`seeded: admin ${admin.phone} (role ${admin.role}), ${await Product.countDocuments()} products, coupon WELCOME10`);
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  seed()
    .then(() => mongoose.disconnect())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
