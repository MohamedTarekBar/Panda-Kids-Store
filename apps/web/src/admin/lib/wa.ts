// Customer-facing WhatsApp messages and time helpers, ported from the live console so the
// copy staff send stays exactly the same.
const money = (v: any) => Number(v || 0).toLocaleString('en-EG');

export const waPhone = (p: any) => String(p || '').replace(/[\s-]/g, '').replace(/^0/, '20');

export function orderWa(o: any): string {
  const itemsTxt = (o.items || [])
    .map((i: any) => `${i.name}${i.code ? ' (' + i.code + ')' : ''}${i.color ? ' لون ' + i.color : ''}${i.size ? ' مقاس ' + i.size : ''} ×${i.qty}`)
    .join('، ');
  const prepaid = !!o.payment_method && o.payment_method !== 'cod';
  const paidNow = o.payment_status === 'paid';
  const link = o.track_url ? ` رابط تتبع الطلب: ${o.track_url}` : '';
  const hello = `السلام عليكم ${o.customer_name}، معكم Panda Kids.`;
  const total = money(o.total);
  const msgs: Record<string, string> = {
    new: prepaid
      ? paidNow
        ? `${hello} تم استلام طلبكم ${o.code} والدفع الإلكتروني: ${itemsTxt}. الإجمالي ${total} ج.م. سنبدأ التجهيز ونوافيكم بالتفاصيل.${link}`
        : `${hello} تم تسجيل طلبكم ${o.code}: ${itemsTxt}. الإجمالي ${total} ج.م، والدفع إلكتروني ولم يكتمل بعد. لن نجهّز الطلب قبل إتمام الدفع، ويمكنكم إكماله أو متابعة الطلب من الرابط.${link}`
      : `${hello} تم تسجيل طلبكم ${o.code}: ${itemsTxt}. الإجمالي ${total} ج.م شاملًا الشحن، والدفع عند الاستلام. هل تؤكدون الطلب؟${link}`,
    confirmed: `${hello} تم تأكيد طلبكم ${o.code} وجارٍ تجهيزه، وسيصلكم قريبًا بإذن الله.${link}`,
    shipped: prepaid
      ? `${hello} طلبكم ${o.code} في الطريق إليكم الآن. الطلب مدفوع مسبقًا ولا يلزم دفع أي مبلغ عند الاستلام. يرجى إبقاء الهاتف متاحًا للمندوب.${link}`
      : `${hello} طلبكم ${o.code} في الطريق إليكم الآن. يرجى إبقاء الهاتف متاحًا للمندوب، والدفع عند الاستلام.${link}`,
    delivered: `${hello} نشكركم على ثقتكم. نأمل أن ينال طلبكم ${o.code} إعجابكم، وإذا كانت لديكم أي ملاحظة أو رغبتم في الاستبدال فنحن في خدمتكم.`,
    returned_shipment: `${hello} عادت شحنة طلبكم ${o.code} إلينا ولم يتم تسليمها. إذا رغبتم في إعادة الشحن أو تعديل العنوان، يرجى إبلاغنا.`,
    returned_customer: `${hello} استلمنا مرتجع طلبكم ${o.code}. سنراجع القطع ونوافيكم بخصوص الاسترداد.`,
    canceled: `${hello} تم إلغاء طلبكم ${o.code}. إذا تم ذلك بالخطأ أو رغبتم في إعادة الطلب، فنحن في خدمتكم.`,
  };
  return `https://wa.me/${waPhone(o.phone)}?text=${encodeURIComponent(msgs[o.status] || msgs.new)}`;
}

/** "من 5 دقيقة" style relative time, same buckets as the live console. */
export function ago(ts: any): string {
  const s = String(ts || '');
  const t = new Date(s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z')).getTime();
  if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'الآن';
  if (m < 60) return 'من ' + m + ' دقيقة';
  if (m < 1440) return 'من ' + Math.round(m / 60) + ' ساعة';
  return 'من ' + Math.round(m / 1440) + ' يوم';
}

/** Escape text before it goes into a print window. */
export const esc = (s: any) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
