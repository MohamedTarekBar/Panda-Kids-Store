import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';

// --- theme overrides (from _theme.js + theme.css.js) ---
import themeJson from '../theme.json' with { type: 'json' };
const theme: any = themeJson;
const NUM = '-?\\d{1,4}(?:\\.\\d{1,3})?';
const RE = {
  color: new RegExp('^(?:#[0-9a-fA-F]{3,8}|rgba?\\(\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*(?:,\\s*(?:0|1|0?\\.\\d{1,3}|1\\.0)\\s*)?\\))$'),
  len: new RegExp('^' + NUM + '(?:px|rem|em)?$'),
  weight: /^[1-9]00$/,
  time: /^\d{1,4}ms$/,
  family: /^[\w؀-ۿ '",-]{1,120}$/,
  shadow: new RegExp('^(?:inset )?(?:' + NUM + '(?:px)? ){2,4}(?:#[0-9a-fA-F]{3,8}|rgba?\\([\\d.,\\s]{5,40}\\))(?:, ?(?:inset )?(?:' + NUM + '(?:px)? ){2,4}(?:#[0-9a-fA-F]{3,8}|rgba?\\([\\d.,\\s]{5,40}\\))){0,2}$'),
  num: /^-?\d{1,4}(?:\.\d{1,2})?$/,
};
export const THEME_GROUPS: Record<string, { src: () => any; prefix: string; re: RegExp; dark?: boolean }> = {
  'color.light': { src: () => theme.color.light, prefix: '', re: RE.color, dark: false },
  'color.dark': { src: () => theme.color.dark, prefix: '', re: RE.color, dark: true },
  'color.palette': { src: () => theme.color.palette, prefix: 'color-', re: RE.color },
  'font.family': { src: () => theme.font.family, prefix: 'font-', re: RE.family },
  'font.size': { src: () => theme.font.size, prefix: 'fs-', re: RE.len },
  'font.weight': { src: () => theme.font.weight, prefix: 'fw-', re: RE.weight },
  'space.px': { src: () => theme.space.px, prefix: 'sp-', re: RE.len },
  'size': { src: () => theme.size, prefix: 'size-', re: RE.len },
  'radius': { src: () => theme.radius, prefix: 'r-', re: RE.len },
  'shadow': { src: () => theme.shadow, prefix: 'shadow-', re: RE.shadow },
  'motion': { src: () => theme.motion, prefix: 'dur-', re: RE.time },
};
const SAFE = /^[^<>"\\\u0000-\u001f]+$/;
export const BRAND: Record<string, (v: string) => boolean> = {
  name: (v) => SAFE.test(v) && v.length <= 80,
  homeTitle: (v) => SAFE.test(v) && v.length <= 120,
  homeDescription: (v) => SAFE.test(v) && v.length <= 300,
  ogImage: (v) => SAFE.test(v) && v.length <= 300 && /^(\/[\w\-./%]+|https:\/\/[^\s]+)$/.test(v),
  themeColor: (v) => /^#[0-9a-fA-F]{6}$/.test(v),
};
export function themeValidate(input: any): any {
  const out: any = {};
  if (!input || typeof input !== 'object') return out;
  for (const [g, vals] of Object.entries(input)) {
    if (g === 'brand') {
      if (!vals || typeof vals !== 'object') continue;
      for (const [k, v] of Object.entries(vals as any)) {
        if (!Object.prototype.hasOwnProperty.call(BRAND, k) || typeof v !== 'string') continue;
        const x = v.trim(); if (!x) continue;
        if (!BRAND[k](x)) throw new Error('bad value for brand.' + k);
        if (x === String(theme.brand[k])) continue;
        (out.brand = out.brand || {})[k] = x;
      }
      continue;
    }
    const def = THEME_GROUPS[g];
    if (!def || !vals || typeof vals !== 'object') continue;
    const allowed = def.src();
    for (const [k, v] of Object.entries(vals as any)) {
      if (!Object.prototype.hasOwnProperty.call(allowed, k) || typeof v !== 'string') continue;
      const s = v.trim();
      if (!def.re.test(s)) throw new Error('bad value for ' + g + '.' + k);
      if (s === String(allowed[k])) continue;
      (out[g] = out[g] || {})[k] = s;
    }
  }
  return out;
}
export function themeToCss(ov: any): string {
  let light = '', dark = '';
  for (const [g, vals] of Object.entries(ov || {})) {
    const def = THEME_GROUPS[g]; if (!def) continue;
    for (const [k, v] of Object.entries(vals as any)) {
      if (!def.re.test(v as string) || !/^[a-z0-9-]+$/i.test(k)) continue;
      const line = `--${def.prefix}${k}:${v};`;
      if (def.dark) dark += line; else light += line;
    }
  }
  return (light ? `:root{${light}}` : '') + (dark ? `html[data-theme="dark"]{${dark}}` : '');
}
export async function loadOverrides(): Promise<any> {
  try { const v = await settingGet('theme_overrides'); return v ? JSON.parse(v) : {}; } catch { return {}; }
}
export async function loadOverrideText(): Promise<string> {
  try { const t = (await settingGet('theme_overrides')) || ''; return t === '{}' ? '' : t; } catch { return ''; }
}
export function themeVersion(text: string): string { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
export function applyBrandOverrides(head: string, ov: any): string {
  // used by the HTML renderer: brand overrides patch meta values in the built index.html
  const b = (ov && ov.brand) || {};
  let out = head;
  if (b.name) out = out.split('Panda Kids Store').join(b.name);
  if (b.homeTitle) out = out.replace(/<title>[^<]*<\/title>/, '<title>' + b.homeTitle + '</title>');
  if (b.themeColor) out = out.replace(/<meta name="theme-color" content="#[0-9a-fA-F]{6}"/, '<meta name="theme-color" content="' + b.themeColor + '"');
  return out;
}

