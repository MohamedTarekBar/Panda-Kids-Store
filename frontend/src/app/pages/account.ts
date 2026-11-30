import { repaintSelf } from '../lib/repaint';
// Account page v2, ported 1:1 from the live store's src/pages/Account.jsx.
import { Component, Input, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { GOVS, api, money, toast } from '../lib/lm';
import { setHead } from '../lib/data';
import { authHeader, signOutAll } from '../lib/auth';
import { govFromPin, loadGovs, pickLocation } from '../lib/geo';
import { suggestArea } from '../lib/districts';
import { BriefcaseComponent, ChevComponent, HomeIcComponent } from '../lib/icons';

const ST: Record<string, string> = { new: 'جديد', confirmed: 'مؤكد', shipped: 'في الطريق', delivered: 'تم التسليم', canceled: 'ملغي' };
const EMPTY: any = { name: '', phone: '', gov: '', city: '', addr: '', bld: '', floor: '', apt: '', landmark: '', at: 'home', pin: null };
const DEL_R = ['لم أعد أستخدم الحساب', 'مخاوف تتعلق بالخصوصية', 'أنشأت حسابًا آخر', 'أخرى'];
const DIS_R = ['المنتج لم يصل', 'المنتج تالف أو به عيب', 'المنتج مختلف عن الوصف', 'منتج ناقص من الطلب', 'مبلغ غير صحيح', 'أخرى'];
const RST: Record<string, string> = { open: 'تم الاستلام', review: 'قيد المراجعة', resolved: 'تم الحل', rejected: 'مرفوض' };
const REQ_ERR: Record<string, string> = { already_open: 'لديكم طلب مفتوح بالفعل. سنتواصل معكم قريبًا', too_many: 'تم إرسال عدد كبير من الطلبات اليوم. يرجى المحاولة لاحقًا', details_required: 'يرجى كتابة بعض التفاصيل', order_canceled: 'هذا الطلب ملغي' };
const RV_ST: Record<string, string> = { pending: 'قيد المراجعة', published: 'منشور', hidden: 'غير منشور' };
const RV_ERR: Record<string, string> = { already_reviewed: 'تم تقييم هذا المنتج من قبل', not_eligible: 'يمكن التقييم بعد تسليم الطلب', bad_rating: 'يرجى اختيار عدد النجوم' };

const line = (d: any) => d && (d.addr || d.city) ? [d.city && 'المنطقة: ' + d.city, d.addr && 'الشارع: ' + d.addr].filter(Boolean).join('، ') : '';

@Component({
  selector: 'pk-recipient',
  standalone: true,
  imports: [NgIf, ChevComponent],
  template: `
  <details class="glass acct-card acct-addr" [open]="open" (toggle)="open = $any($event.currentTarget).open">
    <summary><span class="acct-addr-t">المستلم</span><span class="tag acct-addr-s" style="white-space:normal"><ng-container *ngIf="ok; else add">{{ rec.name }} · <span dir="ltr">{{ rec.phone }}</span></ng-container><ng-template #add>أضيفوا الاسم ورقم الهاتف</ng-template></span><span class="acct-addr-b" aria-hidden="true"><pk-chev /></span></summary>
    <div class="field"><label>الاسم بالكامل</label><input [value]="v.name || ''" autocomplete="name" (input)="v.name = inp($event)" /></div>
    <div class="field"><label>رقم الهاتف</label><input [value]="v.phone || ''" type="tel" inputmode="tel" dir="ltr" style="text-align:right" autocomplete="tel-national" placeholder="01xxxxxxxxx" (input)="v.phone = inp($event)" /></div>
    <p class="tag">يُستخدم هذا الاسم والرقم في كل عناوينكم وطلباتكم، فلا نطلبهما مجددًا.</p>
    <button class="btn full" [disabled]="busy" (click)="save()">{{ busy ? 'جارٍ الحفظ...' : 'حفظ' }}</button>
  </details>
  `,
})
export class RecipientComponent {
  private _rp = repaintSelf();
  @Input() rec: any = null;
  @Input() onSave?: (v: any) => Promise<boolean>;
  open = false;
  v: any = { name: '', phone: '' };
  busy = false;
  get ok() { return this.rec && this.rec.name && this.rec.phone; }
  inp(e: Event) { return (e.target as HTMLInputElement).value; }
  ngOnChanges() { this.v = this.rec || { name: '', phone: '' }; if (this.rec !== null && !this.ok) this.open = true; }
  async save() { this.busy = true; const r = await this.onSave!(this.v); this.busy = false; if (r) this.open = false; }
}

@Component({
  selector: 'pk-addr-card',
  standalone: true,
  imports: [NgIf, NgFor, HomeIcComponent, BriefcaseComponent, ChevComponent],
  template: `
  <details class="glass acct-card acct-addr" [open]="open" (toggle)="open = $any($event.currentTarget).open">
    <summary><span class="acct-addr-t" style="display:inline-flex;align-items:center;gap:var(--sp-6)"><pk-briefcase *ngIf="title === 'عنوان العمل'" /><pk-home-ic *ngIf="title !== 'عنوان العمل'" />{{ title }}</span><span class="tag acct-addr-s" style="white-space:normal">{{ filled ? line(data) : 'لم يُضف بعد' }}</span><span class="acct-addr-b" aria-hidden="true"><pk-chev /></span></summary>
    <button *ngIf="copyFrom && !filled" type="button" class="btn ghost" style="width:100%;margin-bottom:var(--sp-10)" (click)="copyAddr()">نفس عنوان البيت</button>
    <button type="button" class="btn ghost" style="width:100%;margin-bottom:var(--sp-10)" (click)="pick()">{{ d.pin ? 'تعديل الموقع على الخريطة' : 'تحديد الموقع على الخريطة (يملأ المحافظة والمنطقة)' }}</button>
    <p class="tag">الموقع يبقى داخل Panda Kids ولا يُرسل إلى أي خدمة خارجية. المنطقة المقترحة تقريبية ويمكنكم تعديلها.</p>
    <div class="field"><label>المحافظة</label><select [value]="d.gov" (change)="d.gov = inp($event)"><option value="">اختاروا المحافظة</option><option *ngFor="let g of GOVS" [value]="g" [selected]="g === d.gov">{{ g }}</option></select></div>
    <div class="field"><label>المنطقة</label><input [value]="d.city || ''" (input)="d.city = inp($event)" /></div>
    <div class="field"><label>الشارع</label><input [value]="d.addr || ''" (input)="d.addr = inp($event)" /></div>
    <div class="acct-row">
      <div class="field"><label>العمارة</label><input [value]="d.bld || ''" (input)="d.bld = inp($event)" /></div>
      <div class="field"><label>الدور</label><input [value]="d.floor || ''" (input)="d.floor = inp($event)" /></div>
      <div class="field"><label>الشقة</label><input [value]="d.apt || ''" (input)="d.apt = inp($event)" /></div>
    </div>
    <div class="field"><label>علامة مميزة</label><input [value]="d.landmark || ''" (input)="d.landmark = inp($event)" /></div>
    <button class="btn full" [disabled]="saving" (click)="save()">{{ saving ? 'جارٍ الحفظ...' : 'حفظ العنوان' }}</button>
    <button *ngIf="filled" type="button" class="linkbtn" style="margin-top:var(--sp-10)" (click)="del()">حذف هذا العنوان</button>
  </details>
  `,
})
export class AddrCardComponent {
  private _rp = repaintSelf();
  @Input() title = '';
  @Input() data: any = null;
  @Input() copyFrom: any = null;
  @Input() onSave?: (d: any) => Promise<boolean>;
  @Input() onDelete?: () => void;
  d: any = { ...EMPTY };
  saving = false;
  open = false;
  GOVS = GOVS;
  line = line;
  get filled() { return !!(this.data && (this.data.addr || this.data.city)); }
  inp(e: Event) { return (e.target as HTMLInputElement | HTMLSelectElement).value; }
  ngOnChanges() { this.d = { ...EMPTY, ...(this.data || {}) }; }
  copyAddr() { const c = this.copyFrom; this.d = { ...this.d, gov: c.gov || '', city: c.city || '', addr: c.addr || '', bld: c.bld || '', floor: c.floor || '', apt: c.apt || '', landmark: c.landmark || '', pin: c.pin || null }; }
  async pick() { const pin = await pickLocation(this.d.pin); if (!pin) return; await loadGovs(); const g = govFromPin(pin); const a = suggestArea(pin); this.d = { ...this.d, pin, ...(g ? { gov: g } : {}), ...(a && !this.d.city ? { city: a } : {}) }; toast(a ? 'تم تحديد الموقع واقتراح المنطقة. يمكنكم تعديلها' : 'تم تحديد الموقع. أكملوا اسم المنطقة والشارع يدويًا'); }
  async save() { this.saving = true; const ok = await this.onSave!(this.d); this.saving = false; if (ok) this.open = false; }
  del() { if (confirm('حذف ' + this.title + '؟ يُحفظ سجل بالتغيير لدينا.')) this.onDelete!(); }
}

@Component({
  selector: 'pk-req-form',
  standalone: true,
  imports: [NgIf, NgFor],
  template: `
  <div class="acct-req">
    <p *ngIf="kind === 'delete'" class="tag" style="margin:0 0 var(--sp-8)">سيراجع فريقنا الطلب ويحذف الحساب. تبقى بيانات الطلبات السابقة لدينا لأغراض التوصيل والسجلات.</p>
    <div class="field"><label>{{ kind === 'delete' ? 'سبب الحذف' : 'ما المشكلة؟' }}</label><select [value]="reason" (change)="reason = inp($event)"><option *ngFor="let r of reasons" [value]="r">{{ r }}</option></select></div>
    <div class="field"><label>{{ reason === 'أخرى' ? 'التفاصيل' : 'تفاصيل إضافية (اختياري)' }}</label><textarea rows="3" maxlength="800" [value]="details" (input)="details = inp($event)"></textarea></div>
    <div style="display:flex;gap:var(--sp-8)"><button type="button" class="btn" [disabled]="busy" (click)="send()">{{ kind === 'delete' ? 'إرسال طلب الحذف' : 'إرسال الشكوى' }}</button><button type="button" class="btn ghost" (click)="cancel()">إلغاء</button></div>
  </div>
  `,
})
export class ReqFormComponent {
  private _rp = repaintSelf();
  @Input() kind = 'delete';
  @Input() order?: string;
  @Input() onDone?: () => void;
  @Input() onCancel?: () => void;
  reason = '';
  details = '';
  busy = false;
  get reasons() { return this.kind === 'delete' ? DEL_R : DIS_R; }
  inp(e: Event) { return (e.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value; }
  ngOnInit() { this.reason = this.reasons[0]; }
  cancel() { this.onCancel && this.onCancel(); }
  async send() {
    this.busy = true;
    try { await api('/api/auth/requests', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ kind: this.kind, reason: this.reason, details: this.details, order_code: this.order }) }); toast('تم إرسال طلبكم. سنراجعه ونتواصل معكم'); this.onDone && this.onDone(); }
    catch (e: any) { toast(REQ_ERR[e && e.data && e.data.error] || 'تعذّر الإرسال حاليًا. يرجى المحاولة لاحقًا'); }
    this.busy = false;
  }
}

@Component({
  selector: 'pk-review-item',
  standalone: true,
  imports: [NgFor],
  template: `
  <div class="acct-req"><b style="font-size:var(--fs-sm)">{{ it.name }}</b>
    <div class="rv-stars" role="radiogroup" aria-label="التقييم"><button *ngFor="let n of [1,2,3,4,5]" type="button" class="rv-star" [class.on]="n <= rating" role="radio" [attr.aria-checked]="n === rating" [attr.aria-label]="n + ' من 5'" (click)="rating = n">★</button></div>
    <div class="field"><label>رأيكم في المنتج (اختياري)</label><textarea rows="3" maxlength="600" [value]="body" (input)="body = inp($event)"></textarea></div>
    <button type="button" class="btn" [disabled]="busy" (click)="send()">إرسال التقييم</button>
  </div>
  `,
})
export class ReviewItemComponent {
  private _rp = repaintSelf();
  @Input() order = '';
  @Input() it: any;
  @Input() onDone?: () => void;
  rating = 0;
  body = '';
  busy = false;
  inp(e: Event) { return (e.target as HTMLTextAreaElement).value; }
  async send() {
    if (!this.rating) { toast(RV_ERR.bad_rating); return; }
    this.busy = true;
    try { await api('/api/auth/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ order_code: this.order, product_id: this.it.product_id, rating: this.rating, body: this.body }) }); toast('شكرًا لكم. سيظهر تقييمكم بعد مراجعته'); this.onDone && this.onDone(); }
    catch (e: any) { toast(RV_ERR[e && e.data && e.data.error] || 'تعذّر الإرسال حاليًا. يرجى المحاولة لاحقًا'); }
    this.busy = false;
  }
}

@Component({
  selector: 'pk-account',
  standalone: true,
  imports: [NgIf, NgFor, RecipientComponent, AddrCardComponent, ReqFormComponent, ReviewItemComponent],
  template: `
  <main class="wrap acct" style="max-width:36rem;margin-block:var(--sp-20)">
    <section class="glass acct-head">
      <img *ngIf="pic" [src]="pic" alt="" width="64" height="64" referrerpolicy="no-referrer" />
      <span *ngIf="!pic" class="acct-av">{{ initial }}</span>
      <div style="flex:1"><h1>حسابي</h1><div class="tag" style="direction:ltr;text-align:start">{{ user.email || user.name }}</div></div>
      <button type="button" class="btn ghost" style="padding:var(--sp-6) var(--sp-12);font-size:var(--fs-sm);white-space:nowrap;flex:none" (click)="signOutAll()">تسجيل الخروج</button>
    </section>
    <pk-recipient [rec]="rec" [onSave]="saveRec" />
    <h2 class="acct-h">عناويني</h2>
    <pk-addr-card title="عنوان البيت" [data]="home" [onSave]="saveHome" [onDelete]="delHome" />
    <pk-addr-card title="عنوان العمل" [copyFrom]="home && (home.addr || home.city) ? home : null" [data]="work" [onSave]="saveWork" [onDelete]="delWork" />
    <section class="glass acct-card">
      <h2>طلباتي</h2>
      <p *ngIf="orders === null" class="tag">جارٍ التحميل...</p>
      <p *ngIf="orders !== null && !orders.length" class="tag">لا توجد طلبات بعد. <a href="/shop" style="color:var(--bur)">تصفّحوا المنتجات</a></p>
      <div *ngIf="orders && orders.length" class="acct-orders">
        <div *ngFor="let o of orders" class="acct-ord">
          <a [href]="'/track?code=' + enc(o.code)"><b style="direction:ltr">{{ o.code }}</b><span class="acct-chip" [class]="'acct-chip st-' + (o.unpaid ? 'new' : o.status)">{{ o.unpaid ? 'بانتظار الدفع' : (ST[o.status] || o.status) }}</span><span>{{ money(o.total) }}</span></a>
          <div *ngIf="o.status === 'canceled' && o.cancel" class="tag acct-ord-x" style="color:var(--color-danger)">{{ o.cancel.by === 'customer' ? 'ألغيتم هذا الطلب' : 'ألغى فريق باندا كيدز هذا الطلب' }}{{ o.cancel.at ? ' | ' + cancelAt(o.cancel.at) : '' }}{{ o.cancel.reason ? ' | السبب: ' + o.cancel.reason : '' }}</div>
          <a *ngIf="o.can_cancel" class="linkbtn acct-ord-x" [href]="'/track?code=' + enc(o.code)">إلغاء الطلب</a>
          <div *ngFor="let x of myReviews(o.code)" class="tag acct-ord-x">{{ stars(x.rating) }} {{ x.product_name }}: {{ RV_ST[x.status] || x.status }}{{ x.staff_reply ? ' | ردنا: ' + x.staff_reply : '' }}</div>
          <ng-container *ngIf="todoReviews(o.code).length">
            <div *ngIf="formFor === 'r:' + o.code">
              <pk-review-item *ngFor="let it of todoReviews(o.code)" [order]="o.code" [it]="it" [onDone]="loadRvBound" />
              <button type="button" class="linkbtn acct-ord-x" (click)="formFor = ''">إغلاق</button>
            </div>
            <button *ngIf="formFor !== 'r:' + o.code" type="button" class="linkbtn acct-ord-x" (click)="formFor = 'r:' + o.code">قيّموا المنتجات</button>
          </ng-container>
          <div *ngIf="dispute(o.code)" class="tag acct-ord-x">الشكوى: {{ RST[dispute(o.code).status] || dispute(o.code).status }}{{ dispute(o.code).staff_reply ? ' | ردنا: ' + dispute(o.code).staff_reply : '' }}</div>
          <pk-req-form *ngIf="formFor === 'd:' + o.code" kind="dispute" [order]="o.code" [onDone]="disputeDone" [onCancel]="closeForm" />
          <button *ngIf="formFor !== 'd:' + o.code && !liveDispute(o.code) && (o.status === 'canceled' || !o.unpaid)" type="button" class="linkbtn acct-ord-x" (click)="formFor = 'd:' + o.code">الإبلاغ عن مشكلة في هذا الطلب</button>
        </div>
      </div>
    </section>
    <section class="acct-foot">
      <div *ngIf="formFor === 'del'" class="glass acct-card" style="width:100%"><pk-req-form kind="delete" [onDone]="deleteDone" [onCancel]="closeForm" /></div>
      <p *ngIf="formFor !== 'del' && hasDeleteReq" class="tag">تم استلام طلب حذف الحساب وهو قيد المراجعة.</p>
      <button *ngIf="formFor !== 'del' && !hasDeleteReq" class="linkbtn" (click)="formFor = 'del'">طلب حذف الحساب</button>
    </section>
  </main>
  `,
})
export class AccountPage implements OnInit {
  private _rp = repaintSelf();
  @Input() user: any;
  orders: any[] | null = null;
  home: any = null;
  work: any = null;
  pic = '';
  rec: any = null;
  reqs: any[] = [];
  formFor = '';
  rv: any = { mine: [], todo: [] };
  ST = ST;
  cancelAt(t: string) { try { return new Date(String(t).replace(' ', 'T') + 'Z').toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } }
  RST = RST;
  RV_ST = RV_ST;
  money = money;
  signOutAll = signOutAll;

  saveRec = async (v: any) => this.put({ recipient: v }, 'تم حفظ بيانات المستلم');
  saveHome = async (d: any) => this.put({ delivery: d }, 'تم حفظ عنوان البيت');
  saveWork = async (d: any) => this.put({ work: d }, 'تم حفظ عنوان العمل');
  delHome = () => this.put({ delete: 'home' }, 'تم حذف عنوان البيت');
  delWork = () => this.put({ delete: 'work' }, 'تم حذف عنوان العمل');
  closeForm = () => (this.formFor = '');
  disputeDone = () => { this.formFor = ''; this.loadReqs(); };
  deleteDone = () => { this.formFor = ''; this.loadReqs(); };
  loadRvBound = () => this.loadRv();

  get initial() { return String(this.user?.name || this.user?.email || '?').trim().charAt(0).toUpperCase(); }
  get hasDeleteReq() { return !!this.reqs.find((r) => r.kind === 'delete' && (r.status === 'open' || r.status === 'review')); }

  enc(s: string) { return encodeURIComponent(s); }
  stars(n: number) { return '★'.repeat(n); }
  myReviews(code: string) { return this.rv.mine.filter((x: any) => x.order_code === code); }
  todoReviews(code: string) { return this.rv.todo.filter((x: any) => x.order_code === code); }
  dispute(code: string) { return this.reqs.find((r) => r.kind === 'dispute' && r.order_code === code); }
  liveDispute(code: string) { const d = this.dispute(code); return d && (d.status === 'open' || d.status === 'review'); }

  loadReqs = () => api('/api/auth/requests', { headers: authHeader() }).then((r: any) => (this.reqs = r.requests || [])).catch(() => {});
  loadRv() { return api('/api/auth/reviews', { headers: authHeader() }).then((r: any) => (this.rv = { mine: r.mine || [], todo: r.todo || [] })).catch(() => {}); }

  async put(body: any, msg: string): Promise<boolean> {
    try { const r = await api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify(body) }); this.home = r.delivery || null; this.work = r.work || null; if (r.recipient) this.rec = r.recipient; toast(msg); return true; }
    catch (e: any) { toast(e && e.data && e.data.error === 'bad_phone' ? 'رقم الهاتف غير صحيح. يرجى التحقق منه' : 'تعذّر الحفظ حاليًا. يرجى المحاولة لاحقًا'); return false; }
  }

  ngOnInit() {
    setHead('حسابي | Panda Kids Store');
    this.loadReqs(); this.loadRv();
    api('/api/auth/orders', { headers: authHeader() }).then((r: any) => (this.orders = r.orders || [])).catch(() => (this.orders = []));
    api('/api/auth/profile', { headers: authHeader() }).then((r: any) => { if (r.user && r.user.picture) this.pic = r.user.picture; this.home = r.delivery || null; this.work = r.work || null; this.rec = r.recipient || null; }).catch(() => {});
  }
}
