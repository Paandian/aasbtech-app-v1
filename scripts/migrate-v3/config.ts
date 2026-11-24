import 'dotenv/config';

const IDENTIFIER = /^[a-z0-9_]+$/i;
const FORBIDDEN_TARGETS = new Set(['aasbtech', 'v3_raw', 'mysql', 'sys', 'information_schema', 'performance_schema']);

export type EtlConfig = {
  databaseUrl: string;
  sourceSchema: string;
  targetSchema: string;
  encryptionKey: string;
  /** V3 stores DATETIME as Malaysia wall time. */
  sourceOffset: string;
  /** Optional; when absent the manifest step is skipped and G7 is reported as not run. */
  manifestPath: string;
  /** Optional; the hash file may arrive later than the file list. */
  sha256Path: string | null;
};

/**
 * The ETL reads `v3_raw` and writes the database named in `DATABASE_URL`. Both live on one MySQL instance; the user in
 * the URL needs SELECT on the source and write access to the target. The target is deliberately guarded: a typo must not
 * drop or overwrite V3.
 */
export function loadEtlConfig(source: NodeJS.ProcessEnv = process.env): EtlConfig {
  const databaseUrl = source['DATABASE_URL'];
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');

  const sourceSchema = source['V3_RAW_SCHEMA'] ?? 'v3_raw';
  if (!IDENTIFIER.test(sourceSchema)) throw new Error(`invalid V3_RAW_SCHEMA: ${sourceSchema}`);

  const url = new URL(databaseUrl);
  const targetSchema = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!IDENTIFIER.test(targetSchema)) throw new Error(`invalid target schema in DATABASE_URL: ${targetSchema}`);
  if (FORBIDDEN_TARGETS.has(targetSchema.toLowerCase())) {
    throw new Error(`refusing to use ${targetSchema} as the ETL target`);
  }
  if (targetSchema.toLowerCase() === sourceSchema.toLowerCase()) {
    throw new Error('source and target schemas must differ');
  }

  const encryptionKey = source['APP_ENCRYPTION_KEY'];
  if (!encryptionKey) throw new Error('APP_ENCRYPTION_KEY is required (NRIC encryption)');

  const sourceOffset = source['V3_TIME_ZONE'] ?? '+08:00';
  if (!/^[+-]\d{2}:\d{2}$/.test(sourceOffset)) throw new Error(`invalid V3_TIME_ZONE: ${sourceOffset}`);

  const manifestPath = source['V3_DOCS_MANIFEST'] ?? 'data/docs-manifest.tsv.gz';
  const sha256Path = source['V3_DOCS_SHA256'] ?? null;

  return { databaseUrl, sourceSchema, targetSchema, encryptionKey, sourceOffset, manifestPath, sha256Path };
}
