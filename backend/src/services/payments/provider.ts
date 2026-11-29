import type { AppConfig } from '../../config.js';
import type { OrderDoc, PaymentMethod, PaymentStatus } from '../../models/Order.js';

export interface PaymentInitiation {
  /** Status to store on the order after initiation. */
  paymentStatus: PaymentStatus;
  /** How long the customer has to pay before the stock hold is released. */
  holdWindowMs?: number;
  /** Human-readable reference the customer pays with (Fawry reference). */
  reference?: string;
  /** Provider-side transaction id. */
  providerRef?: string;
  /** Customer-facing instructions (Arabic). */
  instructions?: string;
  /** Where to send the customer next (card / valU). */
  redirectUrl?: string;
}

/**
 * The payment provider interface. Each method (COD, card, Fawry, valU)
 * implements it; checkout only talks to this interface, so swapping the demo
 * gateway for the real XPay integration means replacing the provider files,
 * nothing else.
 */
export interface PaymentProvider {
  method: PaymentMethod;
  initiate(order: OrderDoc, config: AppConfig): Promise<PaymentInitiation>;
}

/** Payload accepted on the payment webhook endpoint. */
export interface PaymentWebhookPayload {
  orderNumber: string;
  status: 'paid' | 'failed';
  providerRef?: string;
}
