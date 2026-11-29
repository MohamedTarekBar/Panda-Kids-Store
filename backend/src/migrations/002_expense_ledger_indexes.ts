import type { Db } from 'mongodb';
import type { Migration } from './types.js';

/** Indexes for the expense register, monthly close and cost snapshots (admin finance screens). */
const INDEXES: Record<string, { key: Record<string, 1 | -1>; name: string; unique?: boolean }[]> = {
  expense_categories: [
    { key: { id: 1 }, name: 'expense_categories_id_unique', unique: true },
    { key: { name: 1 }, name: 'expense_categories_name_unique', unique: true },
  ],
  expenses: [
    { key: { id: 1 }, name: 'expenses_id_unique', unique: true },
    { key: { active: 1, frequency: 1 }, name: 'expenses_active_frequency' },
  ],
  sales_forecasts: [{ key: { month: 1 }, name: 'sales_forecasts_month_unique', unique: true }],
  monthly_closes: [{ key: { month: 1 }, name: 'monthly_closes_month_unique', unique: true }],
  order_cost_snapshots: [
    { key: { order_id: 1 }, name: 'cost_snapshots_order_unique', unique: true },
    { key: { month: 1, closed: 1 }, name: 'cost_snapshots_month' },
  ],
};

export const m002: Migration = {
  version: 2,
  name: 'expense-ledger-indexes',
  async up(db: Db) {
    for (const [c, idx] of Object.entries(INDEXES)) {
      await db.collection(c).createIndexes(idx.map((i) => ({ key: i.key, name: i.name, unique: !!i.unique })));
    }
  },
  async down(db: Db) {
    for (const [c, idx] of Object.entries(INDEXES)) {
      for (const i of idx) await db.collection(c).dropIndex(i.name).catch(() => {});
    }
  },
};
