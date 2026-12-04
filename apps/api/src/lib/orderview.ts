// Customer-facing order helpers shared by /api/track and /api/auth/orders.

/** Customer self-cancel: only a new, unpaid COD order with no stock deducted. */
export const canCancel = (o: any): boolean =>
  o.status === 'new' && (!o.payment_method || o.payment_method === 'cod') && !['paid'].includes(String(o.payment_status || '')) && !o.stock_deducted;

/** Who cancelled, when and why (null unless the order is cancelled). `by` is 'customer' or 'staff'. */
export const cancelInfo = (o: any): { by: string; at: string; reason: string } | null =>
  o.status === 'canceled' ? { by: o.canceled_by === 'customer' ? 'customer' : 'staff', at: o.canceled_at || '', reason: o.cancel_reason || '' } : null;
