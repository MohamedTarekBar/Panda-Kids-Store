// Static content pages (FAQ, Terms, Privacy, Returns, Shipping, Contact, Size guide), ported 1:1 from the live store's Static.jsx.
import { useEffect, useState } from 'react';
import { openMessenger, parseJson } from '../lib/lm';
import { getProducts, setHead } from '../lib/data';
import { SG_HTML, STATIC_PAGES, STATIC_TITLES } from './static/content';

const GCOLS: [string, string][] = [['size', 'المقاس'], ['chest', 'الصدر'], ['waist', 'الوسط'], ['hip', 'الأرداف'], ['body_length', 'الطول'], ['shoulder', 'الكتف'], ['sleeve_length', 'الكم'], ['inseam', 'الانسيام']];

// A click inside the page copy on a data-msgr link opens the Messenger handoff.
const onClick = (e: React.MouseEvent) => {
  const el = e.target as HTMLElement;
  const a = el.closest && el.closest('a[data-msgr]');
  if (a) openMessenger(e.nativeEvent);
};

function SizeGuide() {
  const [list, setList] = useState<{ p: any; rows: any[] }[]>([]);
  useEffect(() => {
    setHead('دليل اختيار المنتج المناسب | Panda Kids Store مصر', 'دليل يساعدكم على اختيار الألعاب والمنتجات المناسبة لعمر طفلكم من متجر باندا كيدز.');
    getProducts()
      .then((d) => setList((d || []).map((p: any) => ({ p, rows: parseJson(p.size_guide, []) })).filter((x: any) => Array.isArray(x.rows) && x.rows.length)))
      .catch(() => { /* none */ });
  }, []);
  const cols = (rows: any[]) => GCOLS.filter(([k]) => rows.some((r) => r[k] != null && r[k] !== ''));
  const unit = (rows: any[]) => (rows[0] && rows[0].unit) || 'cm';
  return (
    <main className="wrap" style={{ maxWidth: 'var(--size-640)' }} onClick={onClick}>
      <div dangerouslySetInnerHTML={{ __html: SG_HTML }} />
      {list.length ? (
        <div className="glass" style={{ padding: 'var(--sp-20)', marginTop: 'var(--sp-12)' }}>
          <h2 style={{ fontSize: 'var(--fs-md)', marginBottom: 'var(--sp-8)' }}>أدلة مقاسات خاصة بموديلات معينة</h2>
          {list.map((x) => (
            <div key={x.p.id}>
              <h3 style={{ fontSize: 'var(--fs-md)', margin: 'var(--sp-14) 0 var(--sp-6)' }}>
                <a href={'/product?id=' + x.p.id} style={{ color: 'var(--bur)' }}>{x.p.name}</a>
                {x.p.code ? <span className="tag">{' ' + x.p.code}</span> : null}
              </h3>
              <table>
                <thead>
                  <tr>{cols(x.rows).map((c) => <th key={c[0]}>{c[1]}{c[1] === 'المقاس' ? '' : ' (' + unit(x.rows) + ')'}</th>)}</tr>
                </thead>
                <tbody>
                  {x.rows.map((r: any, i: number) => (
                    <tr key={i}>{cols(x.rows).map((c) => <td key={c[0]}>{r[c[0]] ?? '—'}</td>)}</tr>
                  ))}
                </tbody>
              </table>
              {x.rows[0] && x.rows[0].fit_notes ? <p className="tag" style={{ marginTop: 'var(--sp-4)' }}>{x.rows[0].fit_notes}</p> : null}
            </div>
          ))}
        </div>
      ) : null}
    </main>
  );
}

export default function Static({ page }: { page: string }) {
  useEffect(() => {
    if (page === 'size-guide') return;
    const title = STATIC_TITLES[page] || '';
    setHead(title + ' | Panda Kids Store مصر', title + ' لدى متجر باندا كيدز: ألعاب ومستلزمات أطفال مع الدفع عند الاستلام داخل مصر.');
  }, [page]);

  if (page === 'size-guide') return <SizeGuide />;

  return <main className="wrap" style={{ maxWidth: 'var(--size-640)' }} onClick={onClick} dangerouslySetInnerHTML={{ __html: STATIC_PAGES[page] || '' }} />;
}
