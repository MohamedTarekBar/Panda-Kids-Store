import mongoose from 'mongoose';
import type { Db } from 'mongodb';
import { migrations } from './index.js';
import { MIGRATIONS_COLLECTION, type Migration } from './types.js';

interface AppliedRow {
  _id: number;
  name: string;
  appliedAt: Date;
}

function getDb(): Db {
  const db = mongoose.connection.db;
  if (!db) throw new Error('No MongoDB connection - connect before running migrations');
  return db as unknown as Db;
}

async function appliedVersions(db: Db): Promise<Map<number, AppliedRow>> {
  const rows = await db.collection(MIGRATIONS_COLLECTION).find<AppliedRow>({}).sort({ _id: 1 }).toArray();
  return new Map(rows.map((r) => [r._id, r]));
}

/** Apply every pending migration in version order. Safe to run repeatedly. */
export async function migrateUp(log: (msg: string) => void = () => {}): Promise<string[]> {
  const db = getDb();
  const applied = await appliedVersions(db);
  const ran: string[] = [];
  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    await m.up(db);
    await db.collection(MIGRATIONS_COLLECTION).updateOne(
      { _id: m.version } as never,
      { $set: { name: m.name, appliedAt: new Date() } },
      { upsert: true },
    );
    ran.push(`${m.version}_${m.name}`);
    log(`migration applied: ${m.version}_${m.name}`);
  }
  return ran;
}

/** Roll back the latest applied migration. */
export async function migrateDown(log: (msg: string) => void = () => {}): Promise<string | null> {
  const db = getDb();
  const applied = await appliedVersions(db);
  const latest = [...applied.keys()].sort((a, b) => b - a)[0];
  if (latest == null) return null;
  const m: Migration | undefined = migrations.find((x) => x.version === latest);
  if (!m) throw new Error(`Applied migration ${latest} has no code - cannot roll back`);
  await m.down(db);
  await db.collection(MIGRATIONS_COLLECTION).deleteOne({ _id: latest } as never);
  log(`migration rolled back: ${m.version}_${m.name}`);
  return `${m.version}_${m.name}`;
}

export async function migrateStatus(): Promise<{ version: number; name: string; applied: boolean; appliedAt?: Date }[]> {
  const db = getDb();
  const applied = await appliedVersions(db);
  return migrations.map((m) => ({
    version: m.version,
    name: m.name,
    applied: applied.has(m.version),
    appliedAt: applied.get(m.version)?.appliedAt,
  }));
}
