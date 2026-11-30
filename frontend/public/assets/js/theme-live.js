/* Applies theme changes to an open page without a reload: on save in another tab, on tab focus, and (admin) every 60s. */
(function () {
  var cur = null, style = null;
  function link() { return document.querySelector('link[href^="/api/theme.css"]'); }
  function sync() {
    var l = link(); if (!l) return;
    if (cur === null) { var m = /[?&]v=([\w]+)/.exec(l.getAttribute('href') || ''); cur = m ? m[1] : '0'; }
    fetch('/api/theme.css', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) {
      var m = /theme v=(\w+)/.exec(t); var v = m ? m[1] : '0';
      if (v === cur) return;
      cur = v;
      if (!style) { style = document.createElement('style'); style.id = 'lm-live-theme'; document.head.appendChild(style); }
      style.textContent = t; l.disabled = true;
    }).catch(function () {});
  }
  try { var bc = new BroadcastChannel('panda-theme'); bc.onmessage = sync; window.__lmThemeBc = bc; } catch (e) {}
  document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
  if (location.pathname.indexOf('/admin') === 0 || /^cpandapanel\./.test(location.hostname)) setInterval(function () { if (!document.hidden) sync(); }, 60000);
  window.LMThemeSync = sync;
})();
