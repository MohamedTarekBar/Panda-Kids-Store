import mongoose from 'mongoose';

mongoose.set('autoIndex', false); // indexes are owned by migrations
import { MongoMemoryServer } from 'mongodb-memory-server';
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { seed } from './seed.js';

/**
 * One-command local demo: starts an in-memory MongoDB, seeds it and serves
 * the API - no local Mongo install needed.
 *   npm run demo
 */
async function main() {
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('pandakids');
  process.env.MONGODB_URI = uri;
  process.env.NODE_ENV = process.env.NODE_ENV ?? 'development';
  const config = loadConfig();
  await seed(config);
  const app = await buildApp(config);
  await app.listen({ port: config.port, host: '0.0.0.0' });
  console.log(`demo API on http://localhost:${config.port}/api/v1 (in-memory MongoDB; data resets on exit)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
