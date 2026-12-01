import { describe, expect, it } from 'vitest';

import { poolConfigFromUrl, UTC_SESSION_SQL } from './connection.js';

describe('poolConfigFromUrl', () => {
  it('parses a mysql URL and pins UTC on every connection', () => {
    const config = poolConfigFromUrl('mysql://aasb_app:s3cret%40word@10.0.0.5:3307/v4');

    expect(config).toMatchObject({
      host: '10.0.0.5',
      port: 3307,
      user: 'aasb_app',
      password: 's3cret@word',
      database: 'v4',
      timezone: 'Z',
      initSql: UTC_SESSION_SQL,
      allowPublicKeyRetrieval: true,
    });
  });

  it('defaults the port and accepts an empty password', () => {
    const config = poolConfigFromUrl('mysql://root@127.0.0.1/aasbtech_app_v1');

    expect(config).toMatchObject({ port: 3306, user: 'root', password: '', database: 'aasbtech_app_v1' });
  });

  it('rejects a URL without a database or with another protocol', () => {
    expect(() => poolConfigFromUrl('mysql://root@127.0.0.1:3307')).toThrow(/DATABASE_URL/);
    expect(() => poolConfigFromUrl('postgres://root@127.0.0.1/db')).toThrow(/DATABASE_URL/);
  });
});
