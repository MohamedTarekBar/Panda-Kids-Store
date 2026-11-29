# Cloudflare Pages (free) in front of the Render API

`_worker.js` serves the Angular build and proxies `/api/*` (and `/healthz`) to the API, so the browser stays same-origin (no CORS changes, images at `/api/img/*` work).

1. `cd frontend && npx ng build`
2. Copy `frontend/dist/frontend/browser/*` and `_worker.js` into one folder (worker at the root).
3. Create a Pages project with "Direct Upload" and upload that folder (or its zip), or run `npx wrangler pages deploy <folder> --project-name <name>`.
4. Edit the `API` constant in `_worker.js` if your API is not on the Render URL.

Demo project (separate from the live store): https://panda-rebuild-demo.pages.dev. The free Render API sleeps when idle, so the first request after a pause takes about 50 seconds.
