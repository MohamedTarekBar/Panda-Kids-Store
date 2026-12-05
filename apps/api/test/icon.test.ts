import { describe, expect, it } from 'vitest';
import { cleanIcon, sanitizeSvg } from '../src/lib/icon.js';

// Category icons come from the admin console, so the sanitizer is the boundary between
// "a shop owner drew an icon" and "arbitrary HTML on every storefront page".
describe('sanitizeSvg', () => {
  it('keeps an allowed shape and forces the theme colour', () => {
    const out = sanitizeSvg('<svg viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="#ff0000"/></svg>');
    expect(out).toContain('<svg');
    expect(out).toContain('<path');
    expect(out).not.toContain('#ff0000');
    expect(out).toContain('currentColor');
  });

  it('drops scripts, styles, event handlers and foreign content', () => {
    const out = sanitizeSvg('<svg viewBox="0 0 8 8"><script>alert(1)</script><path d="M0 0" onclick="alert(1)"/><foreignObject><div>x</div></foreignObject></svg>') || '';
    expect(out).not.toMatch(/script|onclick|foreignObject|<div/i);
  });

  it('rejects input that is not an svg at all', () => {
    expect(sanitizeSvg('<div>hi</div>')).toBeNull();
    expect(sanitizeSvg('')).toBeNull();
  });
});

describe('cleanIcon', () => {
  it('accepts one emoji and keeps it as the value', () => {
    const r = cleanIcon('🧸');
    expect(r.ok).toBe(true);
    expect(r.value).toBe('🧸');
  });

  it('accepts an svg only after sanitizing it', () => {
    const r = cleanIcon('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>');
    expect(r.ok).toBe(true);
    expect(r.value).toContain('<svg');
    expect(r.value).toContain('<circle');
  });

  it('rejects a whitelisted name that is not in the list', () => {
    expect(cleanIcon('svg:dragon').ok).toBe(false);
  });

  it('rejects junk', () => {
    expect(cleanIcon('hello world<script>').ok).toBe(false);
  });
});
