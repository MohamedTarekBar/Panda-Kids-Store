// Content-Security-Policy for the storefront without 'unsafe-inline' for scripts: the few inline scripts of the built pages are allowed by hash.
// The admin console keeps the older policy (it still uses inline click handlers) and is served on its own host in production.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const THIRD_SCRIPTS = 'https://accounts.google.com https://connect.facebook.net https://unpkg.com https://analytics.tiktok.com';
const REST =
  "style-src 'self' 'unsafe-inline' https://unpkg.com https://accounts.google.com; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://accounts.google.com https://*.facebook.com https://analytics.tiktok.com; frame-src https://accounts.google.com https://*.facebook.com; object-src 'none'; form-action 'self' https://accounts.google.com; base-uri 'self'; frame-ancestors 'self'";

/** sha256 of every inline <script> body in the top-level .html files of a build folder. */
export function inlineScriptHashes(dir: string, skip: string[] = ['admin.html']): string[] {
  const out = new Set<string>();
  let files: string[] = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.html') && !skip.includes(f)); } catch { return []; }
  for (const f of files) {
    const html = readFileSync(path.join(dir, f), 'utf8');
    for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (/type="application\/(ld\+)?json"/i.test(m[0].slice(0, m[0].indexOf('>')))) continue;
      if (m[1].trim()) out.add("'sha256-" + createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
    }
  }
  return [...out].sort();
}
export const buildCsp = (hashes: string[]) => `default-src 'self'; script-src 'self' ${hashes.join(' ')} ${THIRD_SCRIPTS}; ${REST}`.replace(/\s+/g, ' ');
export const ADMIN_CSP = `default-src 'self'; script-src 'self' 'unsafe-inline' ${THIRD_SCRIPTS}; ${REST}`;
