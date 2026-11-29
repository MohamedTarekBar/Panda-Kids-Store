/* Hosted-demo shim: when the storefront is served from a different origin than the API
   (e.g. GitHub Pages), point /api/* calls at window.PANDA_API_BASE. Empty = same origin (default). */
(function () {
  var base = (window.PANDA_API_BASE || '').replace(/\/+$/, '');
  if (!base) return;
  var orig = window.fetch.bind(window);
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.indexOf('/api/') === 0) input = base + input;
    return orig(input, init);
  };
})();
