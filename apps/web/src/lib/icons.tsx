// Icons ported 1:1 from the live store's src/components/Icons.jsx.
// Emoji are drawn from bundled Twemoji SVGs so they look identical on every device.
const P = 'class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
const mk = (d: string) => `<svg ${P}>${d}</svg>`;

export const ICONS: Record<string, string> = {
  menu: mk('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  bag: mk('<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 016 0v2"/>'),
  heart: mk('<path d="M12 20S4 15 4 9.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15 12 20 12 20z"/>'),
  user: mk('<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/>'),
  heartFill: '<svg class="i" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 20S4 15 4 9.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15 12 20 12 20z"/></svg>',
  home: mk('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
  briefcase: mk('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2"/><path d="M3 13h18"/>'),
  pencil: mk('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'),
  chev: mk('<path d="M6 9l6 6 6-6"/>'),
  grid: mk('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'),
  truck: mk('<path d="M3 7h11v8H3zM14 10h4l3 3v2h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'),
  sun: mk('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: mk('<path d="M20 13.5A8.5 8.5 0 1110.5 4 6.8 6.8 0 0020 13.5z"/>'),
  trash: mk('<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
  back: mk('<path d="M9 5l7 7-7 7"/>'),
  check: mk('<path d="M4 12.5l5 5L20 6.5"/>'),
  plus: mk('<path d="M12 5v14M5 12h14"/>'),
  minus: mk('<path d="M5 12h14"/>'),
  dress: '<svg width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="M16 5l4 4 4-4M16 5l-3 10 3 3-8 17h24l-8-17 3-3-3-10" /></svg>',
  child: '<svg width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="20" cy="12" r="6" /><path d="M12 36v-9a8 8 0 0116 0v9M16 36v-5M24 36v-5" /></svg>',
  sound: mk('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/>'),
  messenger: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.26.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.09.54-.03.88.24 1.83.37 2.9.37 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm5.98 7.46l-2.94 4.67c-.47.74-1.47.93-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.94-4.67c.47-.74 1.47-.93 2.17-.4l2.34 1.75c.2.15.51.15.72 0l3.16-2.4c.42-.32.97.18.69.63z" /></svg>',
};

// whitelisted category icons (keys are what the admin stores as 'svg:<key>')
export const CAT_SVG: Record<string, [string, string, string]> = {
  dress: ['0 0 40 40', '2.2', '<path d="M16 5l4 4 4-4M16 5l-3 10 3 3-8 17h24l-8-17 3-3-3-10"/>'],
  child: ['0 0 40 40', '2.2', '<circle cx="20" cy="12" r="6"/><path d="M12 36v-9a8 8 0 0116 0v9M16 36v-5M24 36v-5"/>'],
  bag: ['0 0 24 24', '1.6', '<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 016 0v2"/>'],
  heart: ['0 0 24 24', '1.6', '<path d="M12 20S4 15 4 9.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15 12 20 12 20z"/>'],
  home: ['0 0 24 24', '1.6', '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'],
  truck: ['0 0 24 24', '1.6', '<path d="M3 7h11v8H3zM14 10h4l3 3v2h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'],
  sun: ['0 0 24 24', '1.6', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'],
};

export const catSvg = (k: string) => {
  const d = CAT_SVG[k];
  return d ? `<svg viewBox="${d[0]}" fill="none" stroke="currentColor" stroke-width="${d[1]}" stroke-linecap="round" stroke-linejoin="round">${d[2]}</svg>` : '';
};

export const twUrl = (e: string): string => {
  const hex = [...String(e || '')].map((c) => c.codePointAt(0)!).filter((n) => n !== 0xfe0f && n !== 0x200d).map((n) => n.toString(16)).join('-');
  return hex ? '/assets/img/tw/' + hex + '.svg' : '';
};

/** Inline icon by name (the Angular build piped the same strings through innerHTML). */
export function Icon({ name, className }: { name: string; className?: string }) {
  const html = ICONS[name] || '';
  if (className) return <span className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
  return <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** <Em e="🧸" size={26} /> renders the bundled Twemoji SVG, identical on every device. */
export function Em({ e, size = 24 }: { e: string; size?: number }) {
  const url = twUrl(e);
  if (!url) return null;
  return <img className="em" alt="" aria-hidden="true" width={size} height={size} src={url} onError={(ev) => { (ev.currentTarget as HTMLElement).style.display = 'none'; }} />;
}

/** Small inline icon for a sub-category chip/link (renders nothing when no icon is set). */
export function SubIco({ icon }: { icon: string }) {
  if (icon && icon.startsWith('<svg')) return <span className="ci" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon }} />;
  const key = icon && icon.startsWith('svg:') && CAT_SVG[icon.slice(4)] ? icon.slice(4) : '';
  if (key) return <span className="ci" aria-hidden="true" dangerouslySetInnerHTML={{ __html: catSvg(key) }} />;
  if (icon && !icon.startsWith('<svg') && !icon.startsWith('svg:')) return <span className="ci ci-emoji" aria-hidden="true"><Em e={icon} size={18} /></span>;
  return null;
}
