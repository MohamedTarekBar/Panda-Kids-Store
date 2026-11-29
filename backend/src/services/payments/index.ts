import type { AppConfig } from '../../config.js';
import type { OrderDoc } from '../../models/Order.js';
import { nextSeq } from '../../models/Counter.js';
import { CARD_HOLD_MIN, FAWRY_HOLD_H } from '../holds.js';
import type { PaymentProvider } from './provider.js';

/** Cash on delivery: nothing to initiate; payment is collected by the courier. */
export const codProvider: PaymentProvider = {
  method: 'cod',
  async initiate() {
    return { paymentStatus: 'cod', instructions: 'الدفع نقدًا عند الاستلام' };
  },
};

/**
 * Card via payment gateway. This build ships a demo gateway (a local page that
 * simulates the gateway callback) so the full flow runs end-to-end without
 * real credentials. Replace with the XPay card provider: same interface,
 * real redirect URL + signed webhook.
 */
export const cardProvider: PaymentProvider = {
  method: 'card',
  async initiate(order: OrderDoc, config: AppConfig) {
    return {
      paymentStatus: 'awaiting',
      holdWindowMs: CARD_HOLD_MIN * 60_000,
      redirectUrl: `${config.storeUrl}/pay-demo/${order.number}?method=card`,
      instructions: 'سيتم تحويلك إلى صفحة الدفع بالبطاقة',
    };
  },
};

/** Fawry: customer pays the reference at any Fawry outlet/app; a later webhook marks the order paid. */
export const fawryProvider: PaymentProvider = {
  method: 'fawry',
  async initiate(order: OrderDoc, config: AppConfig) {
    const seq = await nextSeq('fawry-ref');
    const reference = `9${String(seq).padStart(7, '0')}`;
    return {
      paymentStatus: 'pending_fawry',
      holdWindowMs: FAWRY_HOLD_H * 3600_000,
      reference,
      instructions: [
        `ادفع ${order.total} جنيه من أقرب منفذ فوري أو تطبيق myFawry`,
        `كود الخدمة: ${config.fawryServiceCode}`,
        `رقم المرجع: ${reference}`,
        'يصلك تأكيد الطلب فور تأكيد فوري للدفع',
      ].join(' - '),
    };
  },
};

/** valU installments: customer completes the purchase on valU's page (mobile + OTP). */
export const valuProvider: PaymentProvider = {
  method: 'valu',
  async initiate(order: OrderDoc, config: AppConfig) {
    return {
      paymentStatus: 'awaiting',
      holdWindowMs: CARD_HOLD_MIN * 60_000,
      redirectUrl: `${config.storeUrl}/pay-demo/${order.number}?method=valu`,
      instructions: 'سيتم تحويلك إلى صفحة valU لإكمال التقسيط',
    };
  },
};

const registry: Record<string, PaymentProvider> = {
  cod: codProvider,
  card: cardProvider,
  fawry: fawryProvider,
  valu: valuProvider,
};

export function getProvider(method: string): PaymentProvider | undefined {
  return registry[method];
}
