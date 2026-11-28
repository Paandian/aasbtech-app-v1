import PDFDocument from 'pdfkit';

import type { ClaimGroupDetail, ClaimGroupStatus, ClaimLine } from '@aasb/contracts';

export type ClaimReportStamp = {
  label: string;
  tone: 'draft' | 'review' | 'approved' | 'paid' | 'rejected';
};

const STAMPS: Record<ClaimGroupStatus, ClaimReportStamp | null> = {
  'PRE-DRAFT': { label: 'DRAFT', tone: 'draft' },
  DRAFT: { label: 'DRAFT', tone: 'draft' },
  MANAGER_REVIEW: { label: 'MANAGER REVIEW', tone: 'review' },
  MANAGER_APPROVED: { label: 'MANAGER APPROVED', tone: 'approved' },
  PAYROLL_CLERK_REVIEW: { label: 'CLERK REVIEW', tone: 'review' },
  PAYROLL_CLERK_APPROVED: { label: 'CLERK APPROVED', tone: 'approved' },
  PAYROLL_MANAGER_REVIEW: { label: 'PAYROLL MANAGER REVIEW', tone: 'review' },
  PAID: { label: 'PAID', tone: 'paid' },
  QUERIED: { label: 'QUERIED', tone: 'review' },
  REJECTED: { label: 'REJECTED', tone: 'rejected' },
  PENDING: { label: 'PENDING', tone: 'review' },
  TRANSFERRED: null,
};

const TONE_COLORS: Record<ClaimReportStamp['tone'], string> = {
  draft: '#6B7280',
  review: '#B45309',
  approved: '#15803D',
  paid: '#15803D',
  rejected: '#B91C1C',
};

const PAGE = { width: 841.89, height: 595.28, margin: 28 };
const USABLE_WIDTH = PAGE.width - PAGE.margin * 2;
const SECTION_COLUMNS = [
  'Casefile',
  'Invoice',
  'Claim type',
  'File no',
  'Vehicle',
  'Insurer',
  'Place of loss',
  'Invoice amt',
  'Adj fees',
  'Mileage',
  'Additional',
  'SD stamps',
  'Medical',
  'Police',
  'JPJ',
  'Misc',
  'Typing',
  'Amount',
];
const SECTION_WIDTHS = [100, 50, 42, 40, 44, 46, 48, 45, 40, 38, 38, 34, 38, 34, 30, 30, 32, 42];

/** `TRANSFERRED` has no report; every other status keeps the V3 stamp wording. */
export function claimReportStamp(status: ClaimGroupStatus): ClaimReportStamp | null {
  return STAMPS[status];
}

export function claimReportFileName(month: string, adjusterName: string): string {
  const safe = adjusterName
    .replace(/[^\p{L}\p{N} _-]+/gu, '')
    .trim()
    .replace(/\s+/g, '_');
  return `Claims_Report_${month}_${safe.length > 0 ? safe : 'Adjuster'}.pdf`;
}

function money(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '';
  const number = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(number)) return '';
  const [whole, fraction] = Math.abs(number).toFixed(2).split('.');
  const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${number < 0 ? '-' : ''}${grouped}.${fraction}`;
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function lineCells(line: ClaimLine): string[] {
  return [
    line.casefile_reference ?? line.file_no ?? '',
    line.invoice_no ?? '',
    line.claim_type ?? line.label ?? '',
    line.file_no ?? '',
    line.vehicle_no ?? '',
    line.insurer_name ?? '',
    line.place_of_loss ?? '',
    money(line.invoice_amount),
    money(line.adj_fees),
    money(line.trav_mileage),
    money(line.additional),
    money(line.sd_stamps),
    money(line.medical_report),
    money(line.police_doc),
    money(line.jpj_doc),
    money(line.misc),
    money(line.typing),
    money(line.amount),
  ];
}

function normalizedCategory(line: ClaimLine): string {
  const code = (line.line_type ?? '').toUpperCase();
  if (code.startsWith('ACCOM')) return 'ACCOMODATION';
  if (code.startsWith('HANDPHONE')) return 'HANDPHONE';
  if (code.startsWith('PARKING')) return 'PARKING';
  if (code.startsWith('SPECIFY')) return 'SPECIFY';
  if (code.startsWith('ADVANCE')) return 'ADVANCE';
  return 'DYNAMIC';
}

/** Renders the exact claim form: A4 landscape, repeated table headers, page footer and approval block. */
export async function buildClaimReport(input: { tenantName: string; detail: ClaimGroupDetail }): Promise<Buffer> {
  const { tenantName, detail } = input;
  const stamp = claimReportStamp(detail.status);
  if (stamp === null) throw new Error('A transferred PENDING claim has no report');

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: PAGE.margin, bottom: 4, left: PAGE.margin, right: PAGE.margin },
    bufferPages: true,
  });
  const widths = SECTION_WIDTHS.map((width) => (width / SECTION_WIDTHS.reduce((a, b) => a + b, 0)) * USABLE_WIDTH);
  let y = PAGE.margin;

  const addedPage = (): void => {
    y = PAGE.margin;
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#111827')
      .text(`${tenantName.toUpperCase()} — MONTHLY REIMBURSEMENT CLAIMS`, PAGE.margin, y, {
        width: USABLE_WIDTH - 160,
        lineBreak: false,
      });
    y += 12;
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#6B7280')
      .text(`${detail.adjuster_name} · ${detail.month} · continued`, PAGE.margin, y);
    y += 12;
  };

  const ensure = (height: number): void => {
    if (y + height > PAGE.height - PAGE.margin - 24) {
      doc.addPage();
      addedPage();
    }
  };

  const sectionHeader = (): void => {
    ensure(18);
    doc.rect(PAGE.margin, y, USABLE_WIDTH, 18).fill('#E5EAF3');
    let x = PAGE.margin;
    SECTION_COLUMNS.forEach((column, index) => {
      const width = widths[index] ?? 0;
      doc
        .font('Helvetica-Bold')
        .fontSize(5.6)
        .fillColor('#1F2937')
        .text(column, x + 2, y + 4, { width: width - 4, height: 12, ellipsis: true });
      x += width;
    });
    y += 18;
    doc
      .moveTo(PAGE.margin, y)
      .lineTo(PAGE.margin + USABLE_WIDTH, y)
      .lineWidth(0.5)
      .strokeColor('#9CA3AF')
      .stroke();
  };

  const row = (cells: string[], shade: boolean): void => {
    const height = 11.5;
    if (y + height > PAGE.height - PAGE.margin - 24) {
      doc.addPage();
      addedPage();
      sectionHeader();
    }
    if (shade) doc.rect(PAGE.margin, y, USABLE_WIDTH, height).fill('#F9FAFB');
    let x = PAGE.margin;
    cells.forEach((cell, index) => {
      const width = widths[index] ?? 0;
      doc
        .font('Helvetica')
        .fontSize(6.1)
        .fillColor('#111827')
        .text(cell, x + 2, y + 3, {
          width: width - 4,
          height: height - 3,
          ellipsis: true,
          lineBreak: false,
        });
      x += width;
    });
    y += height;
    doc
      .moveTo(PAGE.margin, y)
      .lineTo(PAGE.margin + USABLE_WIDTH, y)
      .lineWidth(0.3)
      .strokeColor('#E5E7EB')
      .stroke();
  };

  const emptyRow = (label: string): void => {
    ensure(14);
    doc
      .font('Helvetica-Oblique')
      .fontSize(7)
      .fillColor('#6B7280')
      .text(label, PAGE.margin + 4, y + 3);
    y += 14;
  };

  const totalRow = (label: string, amount: number, strong = false): void => {
    ensure(15);
    doc
      .font(strong ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(strong ? 8 : 7.5)
      .fillColor('#111827')
      .text(label, PAGE.margin, y + 3, { width: USABLE_WIDTH - 100, align: 'right' });
    doc
      .font(strong ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(strong ? 8 : 7.5)
      .fillColor('#111827')
      .text(money(amount), PAGE.margin, y + 3, { width: USABLE_WIDTH - 4, align: 'right' });
    y += 15;
  };

  const sectionTitle = (title: string, subtitle: string): void => {
    ensure(26);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827').text(title, PAGE.margin, y);
    y += 10;
    doc.font('Helvetica').fontSize(6.5).fillColor('#6B7280').text(subtitle, PAGE.margin, y);
    y += 10;
  };

  const drawSection = (title: string, subtitle: string, lines: ClaimLine[], empty: string): number => {
    sectionTitle(title, subtitle);
    sectionHeader();
    let total = 0;
    lines.forEach((line, index) => {
      row(lineCells(line), index % 2 === 1);
      total += Number(line.amount);
    });
    if (lines.length === 0) emptyRow(empty);
    return total;
  };

  // Header
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor('#111827')
    .text(tenantName.toUpperCase(), PAGE.margin, y, { width: USABLE_WIDTH - 180, lineBreak: false, ellipsis: true });
  y += 14;
  doc
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .fillColor('#111827')
    .text('MONTHLY REIMBURSEMENT CLAIMS', PAGE.margin, y, { width: USABLE_WIDTH - 180 });
  y += 13;
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#374151')
    .text(
      `Adjuster: ${detail.adjuster_name}    Invoice month: ${detail.month}    Branch: ${detail.branch_name ?? '—'}`,
      PAGE.margin,
      y,
      { width: USABLE_WIDTH - 180 },
    );

  const stampWidth = 150;
  const stampX = PAGE.width - PAGE.margin - stampWidth;
  doc.roundedRect(stampX, PAGE.margin, stampWidth, 24, 4).fill(TONE_COLORS[stamp.tone]);
  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor('#FFFFFF')
    .text(stamp.label, stampX, PAGE.margin + 8, { width: stampWidth, align: 'center' });
  y = Math.max(y + 12, PAGE.margin + 32);

  // Sections A and B
  const totalA = drawSection(
    'SECTION A — INITIAL CLAIMS',
    'Casefiles invoiced in the month.',
    detail.lines_a,
    'No initial claims',
  );
  totalRow('Section A total', totalA, true);
  y += 4;
  const totalB = drawSection(
    'SECTION B — FOLLOW UP / SHARED FILES',
    'Additional or shared casefiles claimed this month.',
    detail.lines_b,
    'No follow up claims',
  );
  totalRow('Section B total', totalB, true);
  totalRow('Grand total A + B', totalA + totalB, true);

  // Section C
  sectionTitle('SECTION C — DYNAMIC CLAIMS', 'Miscellaneous claims and the amount payable.');
  const dynamicLines = detail.lines_c.filter((line) => normalizedCategory(line) === 'DYNAMIC');
  const simpleWidths = [USABLE_WIDTH - 190, 100, 90];
  const simpleHeader = (): void => {
    ensure(16);
    doc.rect(PAGE.margin, y, USABLE_WIDTH, 16).fill('#E5EAF3');
    ['Description', 'Type', 'Amount'].forEach((label, index) => {
      const x = PAGE.margin + (index === 0 ? 0 : simpleWidths.slice(0, index).reduce((a, b) => a + b, 0));
      const width = simpleWidths[index] ?? 0;
      doc
        .font('Helvetica-Bold')
        .fontSize(6.2)
        .fillColor('#1F2937')
        .text(label, x + 2, y + 4, {
          width: width - 4,
        });
    });
    y += 16;
  };
  const simpleRow = (cells: string[], shade: boolean): void => {
    if (y + 12 > PAGE.height - PAGE.margin - 24) {
      doc.addPage();
      addedPage();
      simpleHeader();
    }
    if (shade) doc.rect(PAGE.margin, y, USABLE_WIDTH, 12).fill('#F9FAFB');
    cells.forEach((cell, index) => {
      const x = PAGE.margin + (index === 0 ? 0 : simpleWidths.slice(0, index).reduce((a, b) => a + b, 0));
      const width = simpleWidths[index] ?? 0;
      doc
        .font('Helvetica')
        .fontSize(6.5)
        .fillColor('#111827')
        .text(cell, x + 2, y + 3, { width: width - 4, ellipsis: true, lineBreak: false });
    });
    y += 12;
  };
  simpleHeader();
  if (dynamicLines.length === 0) emptyRow('No dynamic claims');
  dynamicLines.forEach((line, index) => {
    simpleRow([line.label ?? line.line_type ?? 'Expense', line.line_type ?? '', money(line.amount)], index % 2 === 1);
  });

  const categoryTotals = new Map<string, number>();
  for (const line of detail.lines_c) {
    const category = normalizedCategory(line);
    categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + Number(line.amount));
  }
  const sectionCTotal = [...categoryTotals.values()].reduce((sum, value) => sum + value, 0);

  // Keep the whole payable block together; if it does not fit, it starts the next page with its own heading.
  ensure(132);
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827').text('SECTION C — AMOUNT PAYABLE', PAGE.margin, y);
  y += 12;
  totalRow('Subtotal (A + B)', totalA + totalB);
  totalRow('Accommodation', categoryTotals.get('ACCOMODATION') ?? 0);
  totalRow('Handphone bill', categoryTotals.get('HANDPHONE') ?? 0);
  totalRow('Monthly parking', categoryTotals.get('PARKING') ?? 0);
  totalRow('Specified', categoryTotals.get('SPECIFY') ?? 0);
  totalRow('Less travelling advance', -(categoryTotals.get('ADVANCE') ?? 0));
  totalRow('Section C total', sectionCTotal);
  totalRow('Amount payable', totalA + totalB + sectionCTotal, true);

  // Approval block
  y += 8;
  ensure(50);
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#111827').text('APPROVED BY', PAGE.margin, y);
  y += 11;
  const approval = (status: ClaimGroupStatus): { name: string; date: string } | null => {
    const event = detail.events.find((entry) => {
      const payload = entry.payload as { to?: unknown } | null;
      return payload?.to === status;
    });
    return event ? { name: event.actor_name ?? '—', date: shortDate(event.occurred_at) } : null;
  };
  const levels: Array<[string, ClaimGroupStatus]> = [
    ['Level 1 — Manager', 'MANAGER_APPROVED'],
    ['Level 2 — Payroll Clerk', 'PAYROLL_CLERK_APPROVED'],
    ['Level 3 — Payroll Manager', 'PAID'],
  ];
  for (const [label, status] of levels) {
    const found = approval(status);
    doc
      .font('Helvetica')
      .fontSize(6.8)
      .fillColor('#374151')
      .text(`${label}:  ${found ? `${found.name}  ·  ${found.date}` : '—'}`, PAGE.margin, y);
    y += 10;
  }

  // Footer on every buffered page
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    // The wrapper paginates from the cursor, not the explicit footer y; reset it so the footer cannot add a page.
    doc.y = 0;
    doc
      .font('Helvetica')
      .fontSize(6)
      .fillColor('#6B7280')
      .text(
        `Generated ${shortDate(new Date().toISOString())} · Page ${String(index + 1)} of ${String(range.count)}`,
        PAGE.margin,
        PAGE.height - PAGE.margin + 8,
        { width: USABLE_WIDTH, align: 'right', lineBreak: false },
      );
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
