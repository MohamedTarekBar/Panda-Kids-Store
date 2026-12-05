// Category icons: the storefront accepts only a whitelisted SVG rebuild or a single emoji.
// Pure functions, no database access, so they live here and are unit-tested directly.

// ---- category icons: whitelisted SVG rebuild, or exactly one emoji ----
const SVG_KEYS = ['dress', 'child', 'bag', 'heart', 'home', 'truck', 'sun'];
const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const SVG_ATTRS = new Set([
  'd', 'viewbox', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height',
  'transform', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'fill-rule', 'clip-rule', 'opacity', 'fill-opacity', 'stroke-opacity',
]);

/** Rebuild a custom SVG from an allow-list: no scripts, handlers, styles or external refs; colors forced to currentColor. */
export function sanitizeSvg(src: unknown): string | null {
  let t = String(src || '');
  if (t.length > 30000) return null;
  t = t
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  t = t.replace(/<(script|style|foreignObject|title|desc|metadata|defs|image|use|a|animate|set|text|filter|mask|clipPath|linearGradient|radialGradient|pattern|symbol|marker)\b[\s\S]*?(<\/\1\s*>|\/>)/gi, '');
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/g;
  let out = '';
  let depth = 0;
  let rootSeen = false;
  let vb = '';
  let m: RegExpExecArray | null;
  let n = 0;
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
  while ((m = re.exec(t))) {
    if (++n > 400) return null;
    const close = m[1] === '/';
    const tag = m[2].toLowerCase();
    const self = m[4] === '/';
    if (!SVG_TAGS.has(tag)) continue;
    if (close) {
      if (depth > 0) {
        out += '</' + tag + '>';
        depth--;
      }
      continue;
    }
    let attrs = '';
    let am: RegExpExecArray | null;
    attrRe.lastIndex = 0;
    let w = '';
    let h = '';
    while ((am = attrRe.exec(m[3]))) {
      const k = am[1].toLowerCase();
      let v = am[2] !== undefined ? am[2] : am[3] || '';
      if (!SVG_ATTRS.has(k)) continue;
      v = v.trim();
      if (/[<>&"'`]|url\s*\(|javascript|data:|expression/i.test(v) || v.length > 12000) continue;
      if (tag === 'svg') {
        if (k === 'viewbox') {
          if (/^[-\d.\s,eE]+$/.test(v)) vb = v;
        } else if (k === 'width') w = v;
        else if (k === 'height') h = v;
        continue;
      }
      if (k === 'fill' || k === 'stroke') v = v.toLowerCase() === 'none' ? 'none' : 'currentColor';
      if (k === 'width' || k === 'height') {
        if (!/^[\d.]+(px)?$/.test(v)) continue;
      }
      attrs += ' ' + k.replace('viewbox', 'viewBox') + '="' + v + '"';
    }
    if (tag === 'svg') {
      if (rootSeen) continue;
      rootSeen = true;
      if (!vb) {
        const a = parseFloat(w);
        const b = parseFloat(h);
        vb = a > 0 && b > 0 ? `0 0 ${a} ${b}` : '0 0 24 24';
      }
      out += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="currentColor">`;
      depth++;
      if (self) {
        out += '</svg>';
        depth--;
      }
      continue;
    }
    if (!rootSeen) continue;
    if (self) out += '<' + tag + attrs + '/>';
    else {
      out += '<' + tag + attrs + '>';
      depth++;
    }
  }
  if (!rootSeen) return null;
  while (depth-- > 0) out += '</' + (depth === 0 ? 'svg' : 'g') + '>';
  if (!/<(path|circle|ellipse|rect|line|polyline|polygon)\b/.test(out)) return null;
  return out.length <= 8000 ? out : null;
}

/** '' / null = default icon; 'svg:<key>' from the whitelist; or exactly ONE emoji. */
export function cleanIcon(v: unknown): { ok: boolean; value?: string | null; svg?: boolean } {
  if (v == null) return { ok: true, value: null };
  const s = String(v).trim();
  if (!s) return { ok: true, value: null };
  if (/<\s*svg[\s>]/i.test(s)) {
    const c = sanitizeSvg(s);
    return c ? { ok: true, value: c } : { ok: false, svg: true };
  }
  if (s.startsWith('svg:')) return SVG_KEYS.includes(s.slice(4)) ? { ok: true, value: s } : { ok: false };
  if (s.length > 24) return { ok: false };
  const segs = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)];
  if (segs.length !== 1) return { ok: false };
  // eslint-disable-next-line no-misleading-character-class
  if (!/^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*)*)$/u.test(s)) return { ok: false };
  return { ok: true, value: s };
}
