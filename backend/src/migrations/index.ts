import type { Migration } from './types.js';
import { m001 } from './001_initial_indexes.js';
import { m002 } from './002_order_stock_fields.js';

/** Ordered list of all migrations. Never reorder or edit applied entries; append new ones. */
export const migrations: Migration[] = [m001, m002].sort((a, b) => a.version - b.version);
