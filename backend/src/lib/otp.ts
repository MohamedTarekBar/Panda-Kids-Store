import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { mac } from './auth.js';

// --- OTP helpers (from otp/_otp.js). Inert without secrets; a DEV_OTP_CODE env enables a local sign-in. ---
export const waConfigured = (env: any) => !!(env.WA_PHONE_NUMBER_ID && env.WA_ACCESS_TOKEN && env.WA_TEMPLATE_NAME);
export const mailConfigured = (env: any) => !!(env.RESEND_API_KEY && env.OTP_EMAIL_FROM);
export const codeHash = (secret: string, phone: string, code: string) => mac(secret, 'otp', `${phone}|${code}`);
export const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
export async function sendWhatsApp(env: any, phone: string, code: string): Promise<boolean> {
  const to = '2' + phone;
  const r = await fetch(`https://graph.facebook.com/v21.0/${env.WA_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: env.WA_TEMPLATE_NAME, language: { code: env.WA_TEMPLATE_LANG || 'ar' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ],
      },
    }),
  });
  return r.ok;
}
export async function sendEmail(env: any, email: string, code: string): Promise<boolean> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.OTP_EMAIL_FROM, to: [email], subject: 'رمز التحقق من باندا كيدز',
      html: `<div dir="rtl" style="font-family:sans-serif"><p>رمز التحقق الخاص بكم:</p><h2 style="letter-spacing:4px">${code}</h2><p>صالح لمدة 5 دقائق. لا تشاركوه مع أي شخص.</p></div>`,
    }),
  });
  return r.ok;
}

