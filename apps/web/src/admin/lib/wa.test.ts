import { describe, expect, it } from 'vitest';
import { orderWa, waPhone, ago } from './wa';

const order = {
  code: 'P-20261204-4566',
  customer_name: 'منى عبد الرحمن',
  phone: '01012345678',
  status: 'new',
  total: 700,
  payment_method: 'cod',
  payment_status: 'pending',
  items: [{ name: 'جهاز تحكم', code: 'P-1874', color: 'أحمر', size: 'M', qty: 2 }],
  track_url: 'https://www.pandakids.store/track?t=abc',
};

describe('customer WhatsApp message', () => {
  it('opens the customer number in international form', () => {
    expect(waPhone('01012345678')).toBe('201012345678');
    expect(orderWa(order)).toContain('https://wa.me/201012345678?text=');
  });

  it('mentions the order, the items and the total for a cash-on-delivery order', () => {
    const url = decodeURIComponent(orderWa(order));
    expect(url).toContain('P-20261204-4566');
    expect(url).toContain('جهاز تحكم');
    expect(url).toContain('×2');
    expect(url).toContain('700');
    expect(url).toContain('الدفع عند الاستلام');
    expect(url).toContain('track?t=abc');
  });

  it('tells a prepaid customer not to pay on delivery once shipped', () => {
    const url = decodeURIComponent(orderWa({ ...order, status: 'shipped', payment_method: 'xpay', payment_status: 'paid' }));
    expect(url).toContain('مدفوع مسبقًا');
  });
});

describe('ago', () => {
  it('says "الآن" for a fresh timestamp and days for an old one', () => {
    const now = new Date().toISOString();
    expect(ago(now)).toBe('الآن');
    expect(ago(new Date(Date.now() - 3 * 86400000).toISOString())).toContain('يوم');
  });
});
