import { z } from 'zod';

/**
 * Environment, validated once at boot. A missing or malformed variable stops the process with a readable message
 * instead of failing on the first request.
 *
 * Secrets live only here (from the host environment); nothing security-relevant comes from the database
 * (srs/to-be/01 "Deployment and operations").
 */
const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    /** Loopback in production (Nginx is the only public entry); all interfaces in local development. */
    API_HOST: z.string().min(1).default('0.0.0.0'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    /** Shown on the system status page. The deploy script can stamp a release tag here. */
    APP_RELEASE: z.string().min(1).default('local'),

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

    /** Email. `log` writes the reset link / a masked notification to the log; `smtp` is for staging and production. */
    MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(587),
    SMTP_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM: z.string().min(3).optional(),

    /** Where the V3 document volume is mounted on this machine. Missing files surface as DOCUMENT_FILE_MISSING. */
    DOCS_ROOT: z.string().min(1).default('data/docs'),
    /** When set, downloads are served by Nginx through X-Accel-Redirect instead of streamed by Node. */
    DOCS_ACCEL_PREFIX: z.string().optional(),

    /** Merimen CSV feed. Local mode is for development/UAT; SFTP is the V3-compatible production source. */
    MERIMEN_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    MERIMEN_SOURCE: z.enum(['local', 'sftp']).default('local'),
    MERIMEN_LOCAL_ROOT: z.string().min(1).default('data/integration'),
    MERIMEN_SFTP_HOST: z.string().min(1).optional(),
    MERIMEN_SFTP_PORT: z.coerce.number().int().min(1).max(65_535).default(22),
    MERIMEN_SFTP_USERNAME: z.string().min(1).optional(),
    MERIMEN_SFTP_PASSWORD: z.string().optional(),
    MERIMEN_SFTP_INCOMING_DIR: z.string().min(1).default('incoming/cases'),
    MERIMEN_SFTP_TEMP_DIR: z.string().min(1).default('temp'),
    MERIMEN_SFTP_PROCESSED_DIR: z.string().min(1).default('processed/cases'),
    MERIMEN_SFTP_ERROR_DIR: z.string().min(1).default('error/cases'),
    MERIMEN_INTERVAL_MS: z.coerce.number().int().min(60_000).max(86_400_000).default(3_600_000),
    MERIMEN_MAX_FILE_BYTES: z.coerce
      .number()
      .int()
      .min(1_024)
      .max(50 * 1024 * 1024)
      .default(25 * 1024 * 1024),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production' && value.MAIL_TRANSPORT !== 'smtp') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message: 'MAIL_TRANSPORT must be smtp when NODE_ENV=production',
      });
    }

    if (value.MAIL_TRANSPORT !== 'smtp') return;

    if (!value.SMTP_HOST) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_HOST'],
        message: 'SMTP_HOST is required when MAIL_TRANSPORT=smtp',
      });
    }
    if (!value.SMTP_FROM) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_FROM'],
        message: 'SMTP_FROM is required when MAIL_TRANSPORT=smtp',
      });
    }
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
