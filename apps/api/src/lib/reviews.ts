

// --- reviews helpers (from _rev.js) ---
export const REV_STATUS: Record<string, string> = { pending: 'بانتظار الاعتماد', published: 'منشور', hidden: 'مخفي' };
export function shortName(n: unknown): string {
  const p = String(n || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return 'عميل';
  return p.length > 1 ? p[0] + ' ' + p[p.length - 1].charAt(0) + '.' : p[0];
}

