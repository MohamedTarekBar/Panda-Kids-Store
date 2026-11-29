// Logical backup / restore with no external tools: one gzipped NDJSON file per collection.
//   npm run backup  -- [dir]            writes ./backups/<timestamp>/<collection>.ndjson.gz
//   npm run restore -- <dir> [--drop]   loads them back (with --drop, existing documents are replaced)
// Uses MONGODB_URI (or the MONGODB_* parts) from the same validated config as the server.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import mongoose from 'mongoose';
import { EJSON } from 'bson';
import { loadConfig } from '../config.js';

const [cmd, ...rest] = process.argv.slice(2);
const flags = rest.filter((a) => a.startsWith('--'));
const arg = rest.find((a) => !a.startsWith('--'));

async function main() {
  const config = loadConfig();
  await mongoose.connect(config.mongodbUri);
  const db = mongoose.connection.db!;
  if (cmd === 'backup') {
    const dir = path.resolve(arg || path.join('backups', new Date().toISOString().replace(/[:.]/g, '-')));
    fs.mkdirSync(dir, { recursive: true });
    for (const c of await db.listCollections({}, { nameOnly: true }).toArray()) {
      if (c.name.startsWith('system.')) continue;
      const lines: string[] = [];
      for await (const doc of db.collection(c.name).find({})) lines.push(EJSON.stringify(doc, { relaxed: false }));
      fs.writeFileSync(path.join(dir, `${c.name}.ndjson.gz`), zlib.gzipSync(lines.join('\n')));
      console.log(`${c.name}: ${lines.length} documents`);
    }
    console.log('backup written to', dir);
  } else if (cmd === 'restore') {
    if (!arg) throw new Error('usage: restore <dir> [--drop]');
    const dir = path.resolve(arg);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ndjson.gz'))) {
      const name = f.replace(/\.ndjson\.gz$/, '');
      const text = zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString('utf8');
      const docs = text ? text.split('\n').map((l) => EJSON.parse(l)) : [];
      const col = db.collection(name);
      if (flags.includes('--drop')) await col.deleteMany({});
      if (docs.length) await col.insertMany(docs, { ordered: false }).catch((e) => { if (e.code !== 11000 && !e.writeErrors) throw e; });
      console.log(`${name}: ${docs.length} documents restored`);
    }
  } else {
    throw new Error('usage: backup [dir] | restore <dir> [--drop]');
  }
  await mongoose.disconnect();
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
