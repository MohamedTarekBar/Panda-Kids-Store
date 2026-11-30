// Prints the CSP script hashes of a built folder: node scripts/csp-hashes.mjs <dir>   (used to fill the Pages worker policy)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
const dir = process.argv[2]; const out = new Set();
for (const f of readdirSync(dir).filter((x) => x.endsWith('.html') && x !== 'admin.html')) {
  for (const m of readFileSync(path.join(dir, f), 'utf8').matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (m[1].trim()) out.add("'sha256-" + createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
  }
}
console.log([...out].sort().join(' '));
