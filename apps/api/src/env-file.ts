import { config } from 'dotenv';

/**
 * Loads the repository-root .env for local development. Imported first by server.ts, because config.ts validates the
 * environment at module load.
 *
 * In production PM2 supplies the environment and dotenv finds no file, so this is a no-op; dotenv never overrides a
 * variable that is already set.
 */
config({ path: new URL('../../../.env', import.meta.url) });
