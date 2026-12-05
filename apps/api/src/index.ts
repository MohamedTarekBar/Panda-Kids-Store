import { loadDotEnv } from './lib/env.js';

loadDotEnv();

import mongoose from 'mongoose';

mongoose.set('autoIndex', false); // indexes are owned by migrations
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { migrateUp } from './migrations/runner.js';
import { seedDatabase } from './seed.js';

/** Ops escape hatch: SYNC_OWNER_PASSWORD=1 re-hashes the owner's password from ADMIN_PASSWORD at boot (use after rotating the env var, then unset it). */
async function syncOwnerPassword(config: ReturnType<typeof loadConfig>) {
  if (process.env.SYNC_OWNER_PASSWORD !== '1') return;
  const { Staff } = await import('./models.js');
  const { hashPassword } = await import('./lib/live.js');
  const owner: any = await Staff.findOne({ role: 'owner', active: 1 }).sort({ id: 1 }).lean();
  if (!owner) return console.log('SYNC_OWNER_PASSWORD: no owner found');
  await Staff.updateOne({ id: owner.id }, { $set: { pass_hash: await hashPassword(owner.salt, config.liveEnv.ADMIN_PASSWORD) } });
  console.log('SYNC_OWNER_PASSWORD: owner password re-synced from ADMIN_PASSWORD (unset the flag now)');
}

async function main() {
  const config = loadConfig();
  await mongoose.connect(config.mongodbUri);
  if (config.migrateOnBoot) {
    const ran = await migrateUp((m) => console.log(m));
    if (ran.length) console.log(`applied ${ran.length} migration(s) at boot`);
  }
  await syncOwnerPassword(config);
  // First run on an empty database: load the demo catalogue so the store has something to show.
  if (process.env.SEED_ON_BOOT !== 'false') {
    const { Product } = await import('./models.js');
    if ((await Product.estimatedDocumentCount()) === 0) {
      console.log('empty database: seeding the demo catalogue');
      await seedDatabase();
    }
  }
  const app = await buildApp(config);
  await app.listen(config.port, '0.0.0.0');
  console.log(`Panda Kids Store API listening on :${config.port}`);

  const shutdown = async () => {
    await app.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
