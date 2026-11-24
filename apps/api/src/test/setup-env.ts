/**
 * Runs before any test module. config.ts validates the environment at import time, so the defaults must exist first.
 * No test in this suite touches the database; the URL is a placeholder for modules that import config transitively.
 */
process.env['NODE_ENV'] ??= 'test';
process.env['DATABASE_URL'] ??= 'mysql://root@127.0.0.1:3306/aasbtech_app_v1';
