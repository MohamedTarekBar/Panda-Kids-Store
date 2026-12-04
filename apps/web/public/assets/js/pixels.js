/* Panda Kids Store marketing pixels — الـ IDs بتتقري من إعدادات المتجر (لوحة التحكم ← التسويق ← بكسلات الإعلانات).
   لو الاتنين فاضيين مفيش أي كود خارجي بيترفع خالص. */
(function () {
  window.LM = window.LM || {};
  const queue = [];
  const ready = { meta: false, tiktok: false };
  // TikTok standard names where they differ from Meta's
  const TT = { Purchase: 'CompletePayment', ViewContent: 'ViewContent', AddToCart: 'AddToCart', InitiateCheckout: 'InitiateCheckout' };

  function fire(event, params) {
    try { if (ready.meta && window.fbq) window.fbq('track', event, params); } catch {}
    try { if (ready.tiktok && window.ttq) window.ttq.track(TT[event] || event, params); } catch {}
  }
  function flush() { while (queue.length) { const q = queue.shift(); fire(q[0], q[1]); } }

  LM.pixel = function (event, params) {
    params = params || {};
    if (ready.meta || ready.tiktok) fire(event, params);
    else queue.push([event, params]); // holds events that happen before settings arrive
  };

  function loadMeta(id) {
    !(function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', id);
    ready.meta = true;
    window.fbq('track', 'PageView');
    flush();
  }
  function loadTiktok(id) {
    !(function (w, d, t) { w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || []; ttq.methods = ['page', 'track']; ttq.setAndDefer = function (n, e) { n[e] = function () { this.push([e].concat([].slice.call(arguments, 0))); }; }; for (var i = 0; i < ttq.methods.length; i++) { ttq.setAndDefer(ttq, ttq.methods[i]); } ttq.load = function (e) { var s = d.createElement('script'); s.type = 'text/javascript'; s.async = !0; s.src = 'https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=' + e + '&lib=ttq'; var a = d.getElementsByTagName('script')[0]; a.parentNode.insertBefore(s, a); }; ttq.load(id); ttq.page(); })(window, document, 'ttq');
    ready.tiktok = true;
    flush();
  }

  fetch('/api/settings').then((r) => r.json()).then((s) => {
    const meta = String(s.pixel_meta || '').trim();
    const tt = String(s.pixel_tiktok || '').trim();
    if (!meta && !tt) { queue.length = 0; return; } // no pixels configured: drop queued events silently
    // load the ad scripts after the page is interactive (keeps them off the critical path); events queue until then
    let started = false;
    const go = () => { if (started) return; started = true; if (meta) loadMeta(meta); if (tt) loadTiktok(tt); };
    const later = () => setTimeout(go, 1200);
    if (document.readyState === 'complete') later(); else window.addEventListener('load', later, { once: true });
    ['pointerdown', 'keydown', 'scroll', 'visibilitychange'].forEach((ev) => window.addEventListener(ev, go, { once: true, passive: true }));
  }).catch(() => { queue.length = 0; });
})();
