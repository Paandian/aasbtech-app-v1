import { describe, expect, it } from 'vitest';

import {
  buildClaimReport,
  buildSectionCRows,
  claimReportFileName,
  claimReportStamp,
  sortClaimLinesByInvoice,
} from './report.js';

import type { ClaimGroupDetail, ClaimLine } from '@aasb/contracts';

function line(overrides: Partial<ClaimLine> = {}): ClaimLine {
  return {
    id: 1,
    group_id: 1,
    casefile_id: 100,
    casefile_reference: 'AA/TPBI/ST/100/26/KL',
    section: 'A',
    source: 'CASEFILE',
    line_type: null,
    label: null,
    rate: null,
    days: null,
    amount: '150.00',
    invoice_no: 'INV-1',
    invoice_amount: '500.00',
    adj_fees: '25.00',
    place_of_loss: 'Kuala Lumpur',
    claim_type: 'TPBI/ST',
    file_no: '100',
    vehicle_no: 'WXY 1234',
    insurer_name: 'Test Insurer',
    trav_mileage: '50.00',
    additional: '20.00',
    sd_stamps: '10.00',
    medical_report: '20.00',
    police_doc: '10.00',
    jpj_doc: '10.00',
    misc: '10.00',
    typing: '20.00',
    original_group_id: null,
    original_line_id: null,
    moved_from_group_id: null,
    moved_to_group_id: null,
    edit_reason: null,
    ...overrides,
  };
}

function detail(overrides: Partial<ClaimGroupDetail> = {}): ClaimGroupDetail {
  return {
    id: 1,
    adjuster_id: 5,
    adjuster_name: 'Adjuster Vincent',
    month: '2026-10',
    processing_month: '2026-11',
    status: 'PAYROLL_MANAGER_REVIEW',
    branch_id: 2,
    branch_name: 'Takaful',
    total_amount: '150.00',
    section_a_total: '150.00',
    line_count: 1,
    activated_at: '2026-11-01T00:01:00.000Z',
    submitted_at: '2026-11-06T00:01:00.000Z',
    stage_due_at: null,
    hold_until: null,
    correction_open: false,
    returned_from: null,
    return_reason: null,
    paid_at: null,
    paid_amount: null,
    row_version: 2,
    updated_at: '2026-11-29T00:00:00.000Z',
    carried_from_month: null,
    carried_forward_at: null,
    legacy_approval: null,
    minimum_amount: '20000.00',
    below_minimum: true,
    lines_a: [line()],
    lines_b: [],
    lines_c: [],
    notes: [],
    receipts: [],
    messages: [],
    attachments: [],
    events: [
      {
        id: 1,
        event_code: 'CLAIM_STATUS_CHANGED',
        actor_user_id: 9,
        actor_name: 'Manager One',
        source: 'API',
        payload: { to: 'MANAGER_APPROVED' },
        occurred_at: '2026-11-09T00:01:00.000Z',
      },
      {
        id: 2,
        event_code: 'CLAIM_STATUS_CHANGED',
        actor_user_id: 10,
        actor_name: 'Clerk One',
        source: 'API',
        payload: { to: 'PAYROLL_CLERK_APPROVED' },
        occurred_at: '2026-11-12T00:01:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('claim report', () => {
  it('maps every status to the confirmed stamp wording', () => {
    expect(claimReportStamp('DRAFT')?.label).toBe('DRAFT');
    expect(claimReportStamp('MANAGER_REVIEW')?.label).toBe('MANAGER REVIEW');
    expect(claimReportStamp('PAYROLL_CLERK_APPROVED')).toEqual({ label: 'CLERK APPROVED', tone: 'approved' });
    expect(claimReportStamp('PAYROLL_MANAGER_REVIEW')?.label).toBe('PAYROLL MANAGER REVIEW');
    expect(claimReportStamp('PENDING')?.label).toBe('PENDING');
    expect(claimReportStamp('TRANSFERRED')).toBeNull();
  });

  it('builds the V3 filename without path characters', () => {
    expect(claimReportFileName('2026-10', 'Adjuster Vincent')).toBe('Claims_Report_2026-10_Adjuster_Vincent.pdf');
    expect(claimReportFileName('2026-10', '../A/B:C')).toBe('Claims_Report_2026-10_ABC.pdf');
  });

  it('orders Section A and B rows by invoice number, with blanks last', () => {
    const ordered = sortClaimLinesByInvoice([
      line({ invoice_no: 'INV IP10' }),
      line({ invoice_no: null }),
      line({ invoice_no: 'INV IP2' }),
    ]);
    expect(ordered.map((row) => row.invoice_no)).toEqual(['INV IP2', 'INV IP10', null]);
  });

  it('renders a PDF with the sections, totals and approvals', async () => {
    const pdf = await buildClaimReport({ tenantName: 'Associated Adjusters Sdn Bhd', detail: detail() });
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(1500);
  });

  it('paginates a long Section A without throwing', async () => {
    const lines = Array.from({ length: 120 }, (_, index) => line({ id: index + 1, amount: '10.00' }));
    const pdf = await buildClaimReport({
      tenantName: 'Associated Adjusters Sdn Bhd',
      detail: detail({ lines_a: lines }),
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(5000);
  });

  it('renders the permanent Section C rows and please-specify items', async () => {
    const lines = [
      line({
        id: 1,
        section: 'C',
        line_type: 'ACCOMODATION',
        label: 'Accommodation',
        rate: '80.00',
        days: '3',
        amount: '240.00',
      }),
      line({ id: 2, section: 'C', line_type: 'HANDPHONE', label: 'Handphone bill', amount: '50.00' }),
      line({ id: 3, section: 'C', line_type: 'PARKING', label: 'Monthly parking fees', amount: '100.00' }),
      line({ id: 4, section: 'C', line_type: 'SPECIFY', label: 'Car rental', amount: '200.00' }),
      line({ id: 5, section: 'C', line_type: 'ADVANCE', label: 'Travelling advance', amount: '-120.00' }),
    ];
    const pdf = await buildClaimReport({
      tenantName: 'Associated Adjusters Sdn Bhd',
      detail: detail({ lines_c: lines }),
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(1500);
  });

  it('builds one Section C row set with accommodation details and named specify items only', () => {
    const detailValue = detail({
      lines_a: [line({ amount: '100.00' })],
      lines_b: [],
      lines_c: [
        line({
          id: 1,
          section: 'C',
          line_type: 'ACCOMODATION',
          label: 'Accommodation',
          rate: '80.00',
          days: '2.00',
          amount: '160.00',
        }),
        line({ id: 2, section: 'C', line_type: 'HANDPHONE', label: 'Handphone bill', amount: '50.00' }),
        line({
          id: 3,
          section: 'C',
          line_type: 'MONTHLY PARKING FEES',
          label: 'Monthly parking fees',
          amount: '45.00',
        }),
        line({ id: 4, section: 'C', line_type: 'SPECIFY', label: 'Courier service', amount: '60.00' }),
        line({ id: 6, section: 'C', line_type: 'PLEASE SPECIFY', label: null, amount: '10.00' }),
        line({ id: 5, section: 'C', line_type: 'ADVANCE', label: 'Travelling advance', amount: '-400.00' }),
      ],
    });

    const rows = buildSectionCRows(detailValue);
    expect(rows.map((row) => row.label)).toEqual([
      'SUB-TOTAL (A + B)',
      'ACCOMODATION (@ RM 80.00 x 2.00 DAYS)',
      'HANDPHONE BILL',
      'MONTHLY PARKING FEES',
      'Courier service',
      'Misc',
      '(LESS) TRAVELLING ADVANCE',
      'AMOUNT PAYABLE',
    ]);
    expect(rows.every((row) => !row.label.includes('PLEASE SPECIFY'))).toBe(true);
    expect(rows[rows.length - 1]?.amount).toBe(100 + 160 + 50 + 45 + 60 + 10 - 400);
  });

  it('refuses a report for a transferred PENDING claim', async () => {
    await expect(buildClaimReport({ tenantName: 'AASB', detail: detail({ status: 'TRANSFERRED' }) })).rejects.toThrow(
      /no report/i,
    );
  });
});
