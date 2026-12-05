import { z } from 'zod';

/**
 * All configuration comes from the environment and is validated at boot, so a
 * misconfigured deploy fails immediately instead of half-working in production.
 *
 * The variable names and defaults mirror the live store's Cloudflare Pages
 * environment (functions/api/*.js read the same keys), so the port behaves the
 * same when given the same values.
 */
const envBoolean = (fallback: boolean) =>
  z
    .preprocess((v) => (v === undefined || v === '' ? undefined : v === 'true' || v === '1'), z.boolean())
    .default(fallback);

const DEV_ADMIN_PASSWORD = 'dev-admin-password';

/** Outside production the storefront is the Vite dev server, so the API trusts it. */
const DEV_STORE_URL = 'http://localhost:5173';
const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/panda'),
    /** Optional split form (hosted setups): builds a mongodb+srv URI so the password can live in its own secret. */
    MONGODB_HOST: z.string().default(''),
    MONGODB_USER: z.string().default(''),
    MONGODB_PASSWORD: z.string().default(''),
    MONGODB_DB: z.string().default('panda_demo'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    /** Apply pending migrations at boot (safe: migrations are idempotent). */
    MIGRATE_ON_BOOT: envBoolean(true),
    /** Absolute path to the built Angular app; when set the API also serves the storefront. */
    FRONTEND_DIST: z.string().default(''),
    /** Public origin of the store, used for OAuth redirects and the CORS allow-list. */
    STORE_URL: z.string().default('https://www.pandakids.store'),
    /** Extra allowed origins, comma separated (normally empty: the store is same-origin). */
    CORS_ORIGINS: z.string().default(''),
    /** Reverse-proxy hops in front of the API (Render = 1). Used to read the real client IP safely. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),

    // --- storefront behaviour (same keys as the live Pages env) ---
    /** Owner login password (seed / SYNC_OWNER_PASSWORD only). Does NOT sign tokens. */
    ADMIN_PASSWORD: z.string().min(8).default(DEV_ADMIN_PASSWORD),
    /** Signs staff, customer and OTP tokens. Unset = random per boot (sessions end on restart). */
    TOKEN_SECRET: z.string().default(''),
    /** Optional key that lets QA place non-counted test orders and preview hidden products. Empty = feature off. */
    TEST_PREVIEW_KEY: z.string().default(''),
    /** Risk-based phone check at checkout: orders at or above this total need a verified phone (0 = off). */
    OTP_ORDER_OVER: z.string().default('0'),
    /** '1' = orders the fraud rules flagged for review also need a verified phone. */
    OTP_ON_FLAGS: z.string().default('0'),
    SHIPPING_FEE: z.string().default('0'),
    MAX_ORDER_VALUE: z.string().default('20000'),
    REVIEW_ORDER_VALUE: z.string().default('5000'),
    /** '1' = customers must sign in before checkout (live: off). */
    LOGIN_REQUIRED: z.string().default('0'),
    DEMO_EMAIL: z.string().default(''),
    DEMO_CODE: z.string().default(''),

    // --- integrations: all optional, each feature stays inert without its keys ---
    GOOGLE_CLIENT_ID: z.string().default(''),
    FB_APP_ID: z.string().default(''),
    FB_APP_SECRET: z.string().default(''),
    RESEND_API_KEY: z.string().default(''),
    OTP_EMAIL_FROM: z.string().default(''),
    WA_ACCESS_TOKEN: z.string().default(''),
    WA_PHONE_NUMBER_ID: z.string().default(''),
    WA_TEMPLATE_NAME: z.string().default(''),
    WA_TEMPLATE_LANG: z.string().default('ar'),
    XPAY_SECRET_KEY: z.string().default(''),
    XPAY_WEBHOOK_SECRET: z.string().default(''),
    TELEGRAM_BOT_TOKEN: z.string().default(''),
    TELEGRAM_CHAT_ID: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    if (env.ADMIN_PASSWORD === DEV_ADMIN_PASSWORD) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ADMIN_PASSWORD'], message: 'must be set in production' });
    }
    if (env.DEMO_EMAIL && env.DEMO_CODE) console.warn('WARNING: demo sign-in (DEMO_EMAIL/DEMO_CODE) is enabled in production. Unset both for a real deployment.');
    if (env.FRONTEND_DIST && !env.FRONTEND_DIST.startsWith('/')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['FRONTEND_DIST'], message: 'must be an absolute path' });
    }
  });

type Parsed = z.infer<typeof envSchema>;

export interface AppConfig {
  nodeEnv: Parsed['NODE_ENV'];
  isProduction: boolean;
  port: number;
  mongodbUri: string;
  logLevel: Parsed['LOG_LEVEL'];
  migrateOnBoot: boolean;
  frontendDist: string;
  storeUrl: string;
  corsOrigins: string[];
  trustProxyHops: number;
  /**
   * The raw string environment the ported route handlers read (they were
   * written against the live `env` object, where everything is a string).
   */
  liveEnv: Record<string, string>;
}

const LIVE_ENV_KEYS = [
  'ADMIN_PASSWORD', 'TOKEN_SECRET', 'TEST_PREVIEW_KEY', 'OTP_ORDER_OVER', 'OTP_ON_FLAGS', 'SHIPPING_FEE', 'MAX_ORDER_VALUE', 'REVIEW_ORDER_VALUE', 'LOGIN_REQUIRED',
  'DEMO_EMAIL', 'DEMO_CODE', 'GOOGLE_CLIENT_ID', 'FB_APP_ID', 'FB_APP_SECRET',
  'RESEND_API_KEY', 'OTP_EMAIL_FROM', 'WA_ACCESS_TOKEN', 'WA_PHONE_NUMBER_ID', 'WA_TEMPLATE_NAME',
  'WA_TEMPLATE_LANG', 'XPAY_SECRET_KEY', 'XPAY_WEBHOOK_SECRET', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID',
] as const;

import { randomBytes } from 'node:crypto';
const await_free_random = () => randomBytes(32).toString('hex');
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  const e = parsed.data;
  const liveEnv: Record<string, string> = {};
  for (const key of LIVE_ENV_KEYS) liveEnv[key] = String(e[key]);
  if (!liveEnv.TOKEN_SECRET || liveEnv.TOKEN_SECRET.length < 16) {
    if (liveEnv.TOKEN_SECRET) throw new Error('TOKEN_SECRET must be at least 16 characters');
    liveEnv.TOKEN_SECRET = (e.NODE_ENV === 'production' ? '' : 'dev-token-secret-') + (await_free_random());
  }
  return {
    nodeEnv: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.PORT,
    mongodbUri: e.MONGODB_HOST
      ? `mongodb+srv://${encodeURIComponent(e.MONGODB_USER)}:${encodeURIComponent(e.MONGODB_PASSWORD)}@${e.MONGODB_HOST}/${e.MONGODB_DB}?retryWrites=true&w=majority`
      : e.MONGODB_URI,
    logLevel: e.LOG_LEVEL,
    migrateOnBoot: e.MIGRATE_ON_BOOT,
    frontendDist: e.FRONTEND_DIST,
    storeUrl: (e.NODE_ENV === 'production' ? e.STORE_URL : DEV_STORE_URL).replace(/\/+$/, ''),
    trustProxyHops: e.TRUST_PROXY_HOPS,
    corsOrigins: [
      ...new Set([
        ...e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
        ...(e.NODE_ENV === 'production' ? [] : DEV_ORIGINS),
      ]),
    ],
    liveEnv,
  };
}
