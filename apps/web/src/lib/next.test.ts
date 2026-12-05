import { describe, expect, it } from 'vitest';
import { safeNext } from './next';

// The post-login redirect must never leave the store: open redirects are the classic
// way a login link becomes a phishing link.
describe('safeNext', () => {
  it('keeps same-origin paths', () => {
    expect(safeNext('/cart')).toBe('/cart');
    expect(safeNext('/product?id=3')).toBe('/product?id=3');
    expect(safeNext('/account')).toBe('/account');
  });

  it('drops anything that could leave the site', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/admin', '', null, undefined, '/%0d%0aSet-Cookie:x']) {
      expect(safeNext(bad as unknown)).toBe('');
    }
  });
});
