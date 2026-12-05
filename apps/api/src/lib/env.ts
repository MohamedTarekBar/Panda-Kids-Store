import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Load apps/api/.env when it exists, using Node's built-in reader (no dotenv dependency).
 * Real environment variables always win: this only fills the gaps, so a shell export or a
 * hosting panel value is never overwritten by a stray file on disk.
 */
export function loadDotEnv() {
  const path = fileURLToPath(new URL('../../.env', import.meta.url));
  if (!fs.existsSync(path)) return;
  try {
    process.loadEnvFile(path);
  } catch (e) {
    console.warn('could not read .env:', (e as Error).message);
  }
}
