// Labelled, readable address parts (shared by checkout and account). Ported 1:1 from src/lib/addr.js.
export function addrLines(a: any): string[] {
  a = a || {};
  const l1 = [a.gov && 'المحافظة: ' + a.gov, a.city && 'المنطقة: ' + a.city].filter(Boolean).join('، ');
  const l2 = [a.addr && 'الشارع: ' + a.addr, a.bld && 'عمارة ' + a.bld, a.floor && 'الدور ' + a.floor, a.apt && 'شقة ' + a.apt].filter(Boolean).join('، ');
  return [l1, l2].filter(Boolean);
}
