import type { Db } from 'mongodb';

/**
 * A migration is versioned, ordered by version, and must be idempotent:
 * running `up` twice in a row must leave the database in the same state.
 */
export interface Migration {
  version: number;
  name: string;
  up(db: Db): Promise<void>;
  down(db: Db): Promise<void>;
}

export const MIGRATIONS_COLLECTION = 'migrations';
