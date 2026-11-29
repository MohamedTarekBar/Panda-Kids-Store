import type { Migration } from './types.js';

/**
 * Backfill stock-ledger fields on orders created before the stock rule
 * (deduct at shipped/paid) shipped. In-flight orders keep their data; orders
 * already delivered before this migration are treated as already deducted so
 * the new triggers never deduct them a second time.
 * updateMany with a field-exists filter makes this idempotent.
 */
export const m002: Migration = {
  version: 2,
  name: 'order-stock-ledger-fields',
  async up(db) {
    await db.collection('orders').updateMany(
      { stockDeducted: { $exists: false } },
      [
        {
          $set: {
            stockDeducted: { $in: ['$status', ['shipped', 'delivered']] },
            stockIssue: false,
          },
        },
      ],
    );
    await db.collection('orders').updateMany(
      { timeline: { $exists: false } },
      { $set: { timeline: [], contactLog: [] } },
    );
  },
  async down(db) {
    await db.collection('orders').updateMany(
      {},
      { $unset: { stockDeducted: '', stockIssue: '' } },
    );
  },
};
