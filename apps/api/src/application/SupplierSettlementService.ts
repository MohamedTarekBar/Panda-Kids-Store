// Supplier money: what a supplier is owed for the orders it delivered, what has
// been invoiced, what has been paid, and what is still outstanding.
//
// The rule that matters: a supplier is only owed for a request that reached
// `delivered`. Work in progress is shown separately so nobody pays for a parcel
// that has not arrived, and a rejected or cancelled request is worth nothing.
import {
  FulfillmentRequest, Supplier, SupplierInvoice,
} from '../supplierModels.js';
import { nextId, nowUtc } from '../models.js';

export interface SettlementLine {
  request_id: number;
  order_id: number;
  delivered_at: string | null;
  cost: number;
  shipping: number;
  total: number;
}

export interface SettlementStatement {
  supplier: { id: number; name: string; payment_terms: string };
  period: { from: string | null; to: string | null };
  delivered: SettlementLine[];
  delivered_total: number;
  in_progress: { orders: number; value: number };
  invoiced: number;
  paid: number;
  outstanding: number;
  invoices: unknown[];
}

const valueOf = (r: any): number => (Number(r.expected_cost) || 0) + (Number(r.supplier_shipping_cost) || 0);
const inPeriod = (at: string | null | undefined, from: string | null, to: string | null): boolean => {
  if (!at) return false;
  if (from && at < from) return false;
  if (to && at > to) return false;
  return true;
};

export class SupplierSettlementService {
  /** The supplier's account for a period: delivered work, invoices, payments, balance. */
  async statement(supplierId: number, from: string | null = null, to: string | null = null): Promise<SettlementStatement | null> {
    const supplier: any = await Supplier.findOne({ id: supplierId }).lean();
    if (!supplier) return null;
    const requests: any[] = await FulfillmentRequest.find({ supplier_id: supplierId }).lean();
    const delivered = requests
      .filter((r) => r.status === 'delivered' && inPeriod(r.delivered_at, from, to))
      .map((r) => ({
        request_id: r.id,
        order_id: r.order_id,
        delivered_at: r.delivered_at ?? null,
        cost: Number(r.expected_cost) || 0,
        shipping: Number(r.supplier_shipping_cost) || 0,
        total: valueOf(r),
      }))
      .sort((a, b) => String(b.delivered_at).localeCompare(String(a.delivered_at)));
    const open = requests.filter((r) => !['delivered', 'rejected', 'cancelled', 'out_of_stock'].includes(r.status));
    const invoices: any[] = await SupplierInvoice.find({ supplier_id: supplierId }).sort({ id: -1 }).lean();
    const deliveredTotal = delivered.reduce((t, r) => t + r.total, 0);
    const invoiced = invoices.reduce((t, i) => t + (Number(i.amount) || 0), 0);
    const paid = invoices.reduce((t, i) => t + (Number(i.paid_amount) || 0), 0);
    return {
      supplier: { id: supplier.id, name: supplier.name, payment_terms: supplier.payment_terms || 'per_delivered_order' },
      period: { from, to },
      delivered,
      delivered_total: deliveredTotal,
      in_progress: { orders: open.length, value: open.reduce((t, r) => t + valueOf(r), 0) },
      invoiced,
      paid,
      outstanding: Math.max(0, deliveredTotal - paid),
      invoices: invoices.map(({ _id, __v, ...rest }) => rest),
    };
  }

  /**
   * Turn everything delivered in a period into one invoice. Refuses when the
   * period has already been invoiced, so a supplier is never billed twice for
   * the same parcel.
   */
  async createInvoice(
    supplierId: number, from: string | null, to: string | null, actor: string, number?: string,
  ): Promise<{ status: number; body: unknown }> {
    const supplier: any = await Supplier.findOne({ id: supplierId }).lean();
    if (!supplier) return { status: 404, body: { error: 'supplier not found' } };
    const statement = await this.statement(supplierId, from, to);
    if (!statement) return { status: 404, body: { error: 'supplier not found' } };
    if (!statement.delivered.length) return { status: 409, body: { error: 'nothing_delivered_in_period' } };
    const clash = await SupplierInvoice.findOne({ supplier_id: supplierId, period_start: from, period_end: to }).lean();
    if (clash) return { status: 409, body: { error: 'already_invoiced', invoice_id: (clash as any).id } };
    const id = await nextId('supplier_invoices');
    const now = nowUtc();
    const amount = statement.delivered_total;
    await SupplierInvoice.create({
      id,
      supplier_id: supplierId,
      number: String(number || `INV-${id}`).slice(0, 40),
      period_start: from,
      period_end: to,
      amount,
      paid_amount: 0,
      status: 'open',
      note: `${statement.delivered.length} delivered order(s)`,
      created_by: actor,
      created_at: now,
    });
    return { status: 200, body: { ok: true, id, amount, orders: statement.delivered.length } };
  }

  /** Record a payment against an invoice. Never lets a supplier be overpaid by this path. */
  async recordPayment(invoiceId: number, amount: number, actor: string, note = ''): Promise<{ status: number; body: unknown }> {
    const invoice: any = await SupplierInvoice.findOne({ id: invoiceId }).lean();
    if (!invoice) return { status: 404, body: { error: 'not found' } };
    const pay = Math.max(0, Number(amount) || 0);
    if (!pay) return { status: 400, body: { error: 'amount required' } };
    const remaining = Math.max(0, (Number(invoice.amount) || 0) - (Number(invoice.paid_amount) || 0));
    if (pay > remaining) return { status: 409, body: { error: 'overpayment', remaining } };
    const now = nowUtc();
    const paidAmount = (Number(invoice.paid_amount) || 0) + pay;
    await SupplierInvoice.updateOne(
      { id: invoiceId },
      {
        $set: {
          paid_amount: paidAmount,
          status: paidAmount >= (Number(invoice.amount) || 0) ? 'paid' : 'partial',
          paid_at: now,
          note: [invoice.note, note].filter(Boolean).join(' | ').slice(0, 500),
        },
      },
    );
    return { status: 200, body: { ok: true, paid_amount: paidAmount, status: paidAmount >= (Number(invoice.amount) || 0) ? 'paid' : 'partial', by: actor } };
  }
}
