import { repaintSelf } from '../lib/repaint';
// The hero "complete the picture" game, ported 1:1 from the live store's src/pages/HeroGame.jsx.
import { Component, EventEmitter, OnDestroy, OnInit, Output } from '@angular/core';
import { NgIf } from '@angular/common';
import { play, confetti } from '../lib/fx';

const VW = 720, HX = 46, HY = 104, HW = 152, HH = 154, TOL = 18, LO = -HX, HI = VW - HX - HW;
const SHARE_URL = 'https://www.pandakids.store';
const copyText = (txt: string) => new Promise<void>((res, rej) => {
  const fb = () => { try { const a = document.createElement('textarea'); a.value = txt; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); ok ? res() : rej(); } catch (e) { rej(e); } };
  const t = setTimeout(fb, 1200);
  try { navigator.clipboard.writeText(txt).then(() => { clearTimeout(t); res(); }, () => { clearTimeout(t); fb(); }); } catch { clearTimeout(t); fb(); }
});

@Component({
  selector: 'pk-hero-game',
  standalone: true,
  imports: [NgIf],
  template: `
  <div class="pg-in-hero">
    <button type="button" class="pg-back" (click)="onClose.emit()">رجوع</button>
    <svg class="pg-svg" viewBox="0 0 720 360" role="img" aria-label="شعار Panda Kids Store ينقصه جزء">
      <defs><clipPath id="pg-hole"><rect [attr.x]="HX" [attr.y]="HY" [attr.width]="HW" [attr.height]="HH" rx="18" /></clipPath></defs>
      <rect [attr.width]="VW" height="360" fill="#ffffff" />
      <image href="/assets/img/logo-flat.png" x="0" y="59" width="720" height="242" />
      <g *ngIf="!done"><rect [attr.x]="HX" [attr.y]="HY" [attr.width]="HW" [attr.height]="HH" rx="18" fill="#f1f5ef" /><rect [attr.x]="HX" [attr.y]="HY" [attr.width]="HW" [attr.height]="HH" rx="18" fill="none" stroke="#4aae52" stroke-width="4" stroke-dasharray="12 9" /></g>
      <g [attr.transform]="'translate(' + (done ? 0 : dx) + ' 0)'">
        <g clip-path="url(#pg-hole)">
          <rect [attr.width]="VW" height="360" fill="#ffffff" />
          <image href="/assets/img/logo-flat.png" x="0" y="59" width="720" height="242" />
        </g>
        <rect *ngIf="!done" [attr.x]="HX" [attr.y]="HY" [attr.width]="HW" [attr.height]="HH" rx="18" fill="none" stroke="#2f6a3a" stroke-width="5" />
      </g>
    </svg>
    <div *ngIf="step === 0" class="pg-act">
      <label *ngIf="calm" class="pg-rng">حرّكوا القطعة<input type="range" [min]="LO" [max]="HI" step="1" [value]="dx" (input)="slide($event)" /></label>
      <button type="button" class="btn pg-btn" (click)="lock()">ثبّتوا القطعة</button>
    </div>
    <div *ngIf="step === 1 || step === 1.5" class="pg-act">
      <p class="pg-p">شاركوا الصفحة مع أصدقائكم لتكشفوا هل ربحتم خصم 20%.</p>
      <button type="button" class="btn pg-btn" (click)="share()">شاركوا واكشفوا النتيجة</button>
      <button *ngIf="step === 1.5" type="button" class="btn ghost pg-btn" [disabled]="busy" (click)="draw()">تمت المشاركة، اكشفوا النتيجة</button>
    </div>
    <div *ngIf="step === 2 && res" class="pg-act">
      <ng-container *ngIf="res.won">
        <p class="pg-p"><b>مبروك، ربحتم خصم 20%!</b> هذا كودكم:</p>
        <button type="button" class="pg-cd" (click)="copyCode()" aria-label="نسخ الكود">{{ res.code }}</button>
        <small class="pg-sm">يُستخدم مرة واحدة ويصلح لمدة {{ res.days }} يومًا. أدخلوه في السلة عند إتمام الطلب.</small>
        <a class="btn pg-btn" href="/shop">تسوقوا الآن</a>
      </ng-container>
      <p *ngIf="res.limited" class="pg-p">تم تجاوز عدد المحاولات في هذه الساعة. يرجى المحاولة لاحقًا.</p>
      <p *ngIf="res.failed" class="pg-p">تعذر إظهار النتيجة الآن. يرجى المحاولة لاحقًا.</p>
      <ng-container *ngIf="!res.won && !res.limited && !res.failed">
        <p class="pg-p">لم يحالفكم الحظ هذه المرة. شكرًا لمشاركتكم، ويسعدنا أن تجربوا حظكم مرة أخرى لاحقًا.</p>
        <button type="button" class="btn ghost pg-btn" (click)="onClose.emit()">العودة</button>
      </ng-container>
    </div>
    <p class="pg-msg" role="status" aria-live="polite">{{ msg }}</p>
  </div>
  `,
})
export class HeroGameComponent implements OnInit, OnDestroy {
  private _rp = repaintSelf();
  @Output() onClose = new EventEmitter<void>();
  step = 0;
  dx = LO;
  msg = '';
  calm = false;
  res: any = null;
  busy = false;
  VW = VW; HX = HX; HY = HY; HW = HW; HH = HH; LO = LO; HI = HI;
  private dxRef = LO;
  private raf = 0;

  get done() { return this.step > 0; }

  private run = () => {
    cancelAnimationFrame(this.raf);
    const t0 = performance.now();
    const tick = (t: number) => { const v = LO + ((Math.sin(((t - t0) / 2400) * Math.PI * 2 - Math.PI / 2) + 1) / 2) * (HI - LO); this.dxRef = v; this.dx = v; this.raf = requestAnimationFrame(tick); };
    this.raf = requestAnimationFrame(tick);
  };

  ngOnInit() {
    let reduced = false; try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* ignore */ }
    this.calm = reduced;
    if (reduced) { this.dxRef = -60; this.dx = -60; } else this.run();
  }
  ngOnDestroy() { cancelAnimationFrame(this.raf); }

  slide(e: Event) { const v = Number((e.currentTarget as HTMLInputElement).value); this.dxRef = v; this.dx = v; }

  lock() {
    play('pop');
    cancelAnimationFrame(this.raf);
    if (Math.abs(this.dxRef) <= TOL) { this.dx = 0; play('add'); this.msg = 'أحسنتم، اكتملت الصورة.'; setTimeout(() => { this.msg = ''; this.step = 1; }, 800); }
    else { play('miss'); this.msg = Math.abs(this.dxRef) < 90 ? 'اقتربتم كثيرًا، حاولوا مرة أخرى.' : 'لم تستقر القطعة في مكانها، حاولوا مرة أخرى.'; if (!this.calm) this.run(); }
  }

  async draw() {
    this.msg = '';
    this.busy = true;
    try {
      const r = await fetch('/api/game', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shared: true }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) { this.res = d; if (d.won) { play('win'); confetti(); } else play('pop'); } else if (r.status === 429) this.res = { limited: true }; else this.res = { failed: true };
    } catch { this.res = { failed: true }; }
    this.busy = false; this.step = 2;
  }
  async share() {
    const data = { title: 'Panda Kids Store', text: 'العبوا واربحوا خصم 20% من متجر باندا كيدز', url: SHARE_URL };
    const full = data.text + '\n\n' + data.url;
    try { if ((navigator as any).share) { await (navigator as any).share({ text: full }); return this.draw(); } } catch (e: any) { if (e && e.name === 'AbortError') { this.msg = 'لم تتم المشاركة. حاولوا مرة أخرى.'; return; } }
    try { await copyText(full); this.msg = 'تم نسخ الرابط. أرسلوه إلى صديق ثم تابعوا.'; }
    catch { this.msg = 'انسخوا هذا الرابط وأرسلوه إلى صديق: ' + data.url; }
    this.step = 1.5;
  }
  async copyCode() { try { await copyText(this.res.code); this.msg = 'تم نسخ الكود.'; } catch { this.msg = 'انسخوا الكود يدويًا.'; } }
}
