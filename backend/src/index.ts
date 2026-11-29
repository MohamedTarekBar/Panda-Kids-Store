import mongoose from 'mongoose';

mongoose.set('autoIndex', false); // indexes are owned by migrations
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { migrateUp } from './migrations/runner.js';

async function main() {
  const config = loadConfig();
  await mongoose.connect(config.mongodbUri);
  if (config.migrateOnBoot) {
    const ran = await migrateUp((m) => console.log(m));
    if (ran.length) console.log(`applied ${ran.length} migration(s) at boot`);
  }
  const app = await buildApp(config);
  await app.listen({ port: config.port, host: '0.0.0.0' });
  app.log.info(`${config.storeName} API listening on :${config.port}`);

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
