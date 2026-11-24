import { z } from 'zod';

/**
 * Environment, validated once at boot. A missing or malformed variable stops the process with a readable message
 * instead of failing on the first request.
 *
 * Secrets live only here (from the host environment); nothing security-relevant comes from the database
 * (srs/to-be/01 "Deployment and operations").
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  /** HS256 key. 32 characters is the HS256 minimum; generate 48 random bytes and base64 them. */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().min(1).default('aasb-v4'),
  JWT_AUDIENCE: z.string().min(1).default('aasb-api'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),

  /** Where reset links point. The web client owns /reset; the API only mints the token. */
  APP_WEB_URL: z.url().default('http://localhost:5173'),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1_440).default(30),

  /** Worker: how often the outbox is polled, how many rows one batch takes, and when a notification gives up. */
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(250).max(300_000).default(5_000),
  OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(20),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),

  /** AES-256-GCM key (32 bytes, base64). Seals TOTP secrets now and NRIC values from P5-02. */
  APP_ENCRYPTION_KEY: z.string().refine((value) => {
    try {
      return Buffer.from(value, 'base64').length === 32;
    } catch {
      return false;
    }
  }, 'APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded'),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`invalid environment: ${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
