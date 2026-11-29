import { z } from 'zod';

/**
 * All configuration comes from the environment and is validated at boot.
 * The process refuses to start with invalid or (in production) insecure config.
 */
/** z.coerce.boolean() treats the string "false" as true; parse env booleans explicitly. */
const envBoolean = (fallback: boolean) =>
  z.preprocess(
    (v) => (v === 'false' || v === '0' ? false : v === 'true' || v === '1' || v === undefined ? true : v),
    z.boolean(),
  ).default(fallback);

const envSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    STORE_URL: z.string().url().default('http://localhost:4200'),
    MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017/pandakids'),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters').default('dev-only-secret-0123456789'),
    JWT_EXPIRES_IN: z.string().default('30d'),
    STORE_NAME: z.string().default('Panda Kids Store'),
    SHIPPING_FEE_EGP: z.coerce.number().min(0).default(50),
    SUPPORT_PHONE: z.string().default('01550506075'),
    PAYMENT_WEBHOOK_SECRET: z.string().min(8).default('dev-webhook-secret'),
    FAWRY_SERVICE_CODE: z.string().default('788'),
    FAWRY_MIN_TOTAL_EGP: z.coerce.number().min(0).default(50),
    VALU_MIN_TOTAL_EGP: z.coerce.number().min(0).default(50),
    TELEGRAM_BOT_TOKEN: z.string().default(''),
    TELEGRAM_CHAT_ID: z.string().default(''),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    /** Run pending migrations automatically at boot (default true). */
    MIGRATE_ON_BOOT: envBoolean(true),
    SEED_ADMIN_PHONE: z.string().default('01000000000'),
    SEED_ADMIN_PASSWORD: z.string().default('admin12345'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.JWT_SECRET.startsWith('dev-only')) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'JWT_SECRET must be set to a strong secret in production' });
      }
      if (env.PAYMENT_WEBHOOK_SECRET.startsWith('dev-')) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'PAYMENT_WEBHOOK_SECRET must be set in production' });
      }
    }
  });

export type AppConfig = {
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  storeUrl: string;
  mongodbUri: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  storeName: string;
  shippingFeeEgp: number;
  supportPhone: string;
  paymentWebhookSecret: string;
  fawryServiceCode: string;
  fawryMinTotalEgp: number;
  valuMinTotalEgp: number;
  telegramBotToken: string;
  telegramChatId: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
  migrateOnBoot: boolean;
  seedAdminPhone: string;
  seedAdminPassword: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    nodeEnv: e.NODE_ENV,
    storeUrl: e.STORE_URL,
    mongodbUri: e.MONGODB_URI,
    jwtSecret: e.JWT_SECRET,
    jwtExpiresIn: e.JWT_EXPIRES_IN,
    storeName: e.STORE_NAME,
    shippingFeeEgp: e.SHIPPING_FEE_EGP,
    supportPhone: e.SUPPORT_PHONE,
    paymentWebhookSecret: e.PAYMENT_WEBHOOK_SECRET,
    fawryServiceCode: e.FAWRY_SERVICE_CODE,
    fawryMinTotalEgp: e.FAWRY_MIN_TOTAL_EGP,
    valuMinTotalEgp: e.VALU_MIN_TOTAL_EGP,
    telegramBotToken: e.TELEGRAM_BOT_TOKEN,
    telegramChatId: e.TELEGRAM_CHAT_ID,
    logLevel: e.LOG_LEVEL,
    migrateOnBoot: e.MIGRATE_ON_BOOT,
    seedAdminPhone: e.SEED_ADMIN_PHONE,
    seedAdminPassword: e.SEED_ADMIN_PASSWORD,
  };
}
