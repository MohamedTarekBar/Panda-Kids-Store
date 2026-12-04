import mongoose from 'mongoose';

mongoose.set('autoIndex', false); // indexes are owned by migrations
import { loadConfig } from './config.js';
import { migrateDown, migrateStatus, migrateUp } from './migrations/runner.js';

/**
 * Migration CLI.
 *   npm run migrate -- up      apply all pending migrations
 *   npm run migrate -- down    roll back the latest migration
 *   npm run migrate -- status  list migrations and their state
 */
async function main() {
  const command = process.argv[2] ?? 'up';
  const config = loadConfig();
  await mongoose.connect(config.mongodbUri);
  try {
    if (command === 'up') {
      const ran = await migrateUp((m) => console.log(m));
      console.log(ran.length ? `applied ${ran.length} migration(s)` : 'already up to date');
    } else if (command === 'down') {
      const rolled = await migrateDown((m) => console.log(m));
      console.log(rolled ? `rolled back ${rolled}` : 'nothing to roll back');
    } else if (command === 'status') {
      for (const row of await migrateStatus()) {
        console.log(`${row.applied ? '[x]' : '[ ]'} ${row.version}_${row.name}${row.appliedAt ? ` (${row.appliedAt.toISOString()})` : ''}`);
      }
    } else {
      console.error(`unknown command: ${command} (use up|down|status)`);
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
