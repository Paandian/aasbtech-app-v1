import {
  AdminIntegrationApproveSchema,
  AdminIntegrationBatchListQuerySchema,
  AdminIntegrationRejectSchema,
  AdminIntegrationRowListQuerySchema,
} from '@aasb/contracts';
import { describe, expect, it } from 'vitest';

describe('admin integration contracts', () => {
  it('allows an approve comment to be omitted or empty', () => {
    expect(AdminIntegrationApproveSchema.parse({})).toEqual({});
    expect(AdminIntegrationApproveSchema.parse({ comment: '  ' })).toEqual({ comment: '' });
    expect(AdminIntegrationApproveSchema.parse({ comment: 'Matched claim' })).toEqual({ comment: 'Matched claim' });
  });

  it('requires a reason to reject', () => {
    expect(() => AdminIntegrationRejectSchema.parse({})).toThrow();
    expect(() => AdminIntegrationRejectSchema.parse({ comment: '  ' })).toThrow();
    expect(AdminIntegrationRejectSchema.parse({ comment: 'Duplicate claim' })).toEqual({ comment: 'Duplicate claim' });
  });

  it('rejects an unknown row filter', () => {
    expect(AdminIntegrationRowListQuerySchema.parse({ status: 'PENDING', batch_id: '2' })).toMatchObject({
      status: 'PENDING',
      batch_id: 2,
    });
    expect(() => AdminIntegrationRowListQuerySchema.parse({ password: 'secret' })).toThrow();
    expect(() => AdminIntegrationBatchListQuerySchema.parse({ password: 'secret' })).toThrow();
  });
});
