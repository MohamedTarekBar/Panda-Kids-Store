// Pages the Angular app really serves (keep in step with frontend/src/app/app.routes.ts; a test compares them).
// Anything else gets the branded 404 page with a real 404 status and noindex.
export const SPA_ROUTES = new Set([
  '', 'shop', 'product', 'cart', 'checkout', 'track', 'account', 'login', 'aff',
  'faq', 'terms', 'privacy', 'returns', 'shipping', 'contact', 'size-guide', 'about', 'toys-egypt',
]);

/** Scanner traffic: CMS, dotfiles, backups, server-side scripts. Answered with the same bare 404 as every other unknown path. */
export const PROBE_PATH = /^\/(?:wp-[^/]*|xmlrpc\.php|phpmyadmin[^/]*|pma|cgi-bin|vendor|\.[^/]*|.*\/\.[^/]*)(?:\/|$)|\.(?:php\d?|asp|aspx|jsp|cgi|env|git|bak|old|sql|ini|ya?ml|log|zip|tar|gz)$/i;

export const NOT_FOUND_BODY = 'Not Found';
