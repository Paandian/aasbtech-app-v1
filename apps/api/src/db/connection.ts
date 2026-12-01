import type { PoolConfig } from 'mariadb';

/**
 * V3 shares one MySQL instance whose global time zone is `SYSTEM` (`+08`), and changing that globally would alter V3's
 * behaviour. V4 stores UTC (`DATETIME(3)`), and its `@default(now())` columns are evaluated by MySQL, so every V4
 * connection must pin the session time zone rather than trust the server default.
 */
export const UTC_SESSION_SQL = "SET time_zone = '+00:00'";

export type V4PoolConfig = Pick<
  PoolConfig,
  'host' | 'port' | 'user' | 'password' | 'database' | 'timezone' | 'initSql' | 'allowPublicKeyRetrieval'
>;

/**
 * Turns `mysql://user:password@host:port/database` into a pool config with a UTC session.
 *
 * Parsed here instead of passing the URL straight to the driver because the session `initSql` and the driver
 * `timezone` are options, not URL parameters. Connection-pool tuning (if ever needed) belongs in this object too.
 *
 * `allowPublicKeyRetrieval` is required for MySQL 8 `caching_sha2_password` after the server restarts: the fast-auth
 * cache is cold, so the first connection needs the server's RSA public key. The V4 database is local, so retrieving it
 * over the same connection is safe. Without this, the API starts but every query fails with error 45028 / P2039.
 */
export function poolConfigFromUrl(raw: string): V4PoolConfig {
  const url = new URL(raw);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));

  if (url.protocol !== 'mysql:' || !url.hostname || !database) {
    throw new Error('DATABASE_URL must be mysql://user:password@host:port/database');
  }

  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    /** Date/time parsing is UTC; `initSql` makes the server agree. */
    timezone: 'Z',
    initSql: UTC_SESSION_SQL,
    allowPublicKeyRetrieval: true,
  };
}
