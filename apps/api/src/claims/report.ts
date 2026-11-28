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
  'NO.',
  'TYPE',
  'FILE NO.',
  'VEHICLE NO.',
  'INSURER',
  'INV NO.',
  'INV AMT',
  'ADJ FEES',
  'PLACE OF LOSS',
  'TRAVEL',
  'ADD.',
  'SD & STAMPS',
  'MEDICAL',
  'POLICE',
  'JPJ',
  'MISC',
  'TYPING',
  'TOTAL',
];
const SECTION_WIDTHS = [24, 66, 44, 62, 62, 62, 46, 42, 72, 40, 38, 46, 42, 38, 32, 32, 38, 50];
/** Columns 6..17 are right-aligned money columns; 8 (place of loss) is text. */
const NUMERIC_COLUMNS = [6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17];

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

/** The sample orders Section A/B by invoice number; blank invoice numbers go last. */
export function sortClaimLinesByInvoice(lines: ClaimLine[]): ClaimLine[] {
  return [...lines].sort((left, right) => {
    const a = left.invoice_no?.trim() ?? '';
    const b = right.invoice_no?.trim() ?? '';
    if (a === '' && b !== '') return 1;
    if (b === '' && a !== '') return -1;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function claimType(line: ClaimLine): string {
  if (line.claim_type) return line.claim_type;
  const reference = line.casefile_reference ?? '';
  const parts = reference.split('/').filter(Boolean);
  if (parts.length >= 3) return `${parts[1] ?? ''}/${parts[2] ?? ''}`;
  return line.label ?? '';
}

function lineCells(line: ClaimLine, index: number): string[] {
  return [
    String(index + 1),
    claimType(line),
    line.file_no ?? (line.casefile_id === null ? (line.casefile_reference ?? '') : String(line.casefile_id)),
    line.vehicle_no ?? '',
    line.insurer_name ?? '',
    line.invoice_no ?? '',
    money(line.invoice_amount),
    money(line.adj_fees),
    line.place_of_loss ?? '',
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

function numericValue(line: ClaimLine, column: number): number {
  switch (column) {
    case 6:
      return Number(line.invoice_amount ?? 0);
    case 7:
      return Number(line.adj_fees ?? 0);
    case 9:
      return Number(line.trav_mileage);
    case 10:
      return Number(line.additional);
    case 11:
      return Number(line.sd_stamps);
    case 12:
      return Number(line.medical_report);
    case 13:
      return Number(line.police_doc);
    case 14:
      return Number(line.jpj_doc);
    case 15:
      return Number(line.misc);
    case 16:
      return Number(line.typing);
    case 17:
      return Number(line.amount);
    default:
      return 0;
  }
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
          align: NUMERIC_COLUMNS.includes(index) ? 'right' : 'left',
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

  const sectionTitle = (title: string, subtitle: string, count?: number): void => {
    ensure(26);
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#111827')
      .text(title, PAGE.margin, y, { width: USABLE_WIDTH - 80 });
    if (count !== undefined) {
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#111827')
        .text(`TOTAL CLAIMS: ${String(count)}`, PAGE.margin, y, {
          width: USABLE_WIDTH,
          align: 'right',
        });
    }
    y += 10;
    doc.font('Helvetica').fontSize(6.5).fillColor('#6B7280').text(subtitle, PAGE.margin, y);
    y += 10;
  };

  const drawSection = (title: string, subtitle: string, lines: ClaimLine[], empty: string): ClaimLine[] => {
    const ordered = sortClaimLinesByInvoice(lines);
    sectionTitle(title, subtitle, ordered.length);
    sectionHeader();
    ordered.forEach((line, index) => row(lineCells(line, index), index % 2 === 1));
    if (ordered.length === 0) emptyRow(empty);
    return ordered;
  };

  /** A peach totals row with the label in the text area and per-column sums in the money columns. */
  const subtotalRow = (label: string, lines: ClaimLine[]): void => {
    ensure(15);
    doc.rect(PAGE.margin, y, USABLE_WIDTH, 15).fill('#FBE3D1');
    const textWidth = widths.slice(0, 6).reduce((sum, width) => sum + width, 0);
    doc
      .font('Helvetica-Bold')
      .fontSize(6.8)
      .fillColor('#111827')
      .text(label, PAGE.margin, y + 4, { width: textWidth - 4, align: 'right' });
    let x = PAGE.margin + textWidth;
    for (let column = 6; column < SECTION_COLUMNS.length; column += 1) {
      const width = widths[column] ?? 0;
      if (column !== 8) {
        const total = lines.reduce((sum, line) => sum + numericValue(line, column), 0);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .fillColor('#111827')
          .text(money(total), x + 2, y + 4, { width: width - 4, align: 'right' });
      }
      x += width;
    }
    y += 15;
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
  const aLines = drawSection(
    'SECTION A — INITIAL CLAIMS',
    'Casefiles invoiced in the month.',
    detail.lines_a,
    'No initial claims',
  );
  subtotalRow('SUB-TOTAL (Section A)', aLines);
  y += 4;
  const bLines = drawSection(
    'SECTION B — FOLLOW UP / SHARED FILES',
    'Additional or shared casefiles claimed this month.',
    detail.lines_b,
    'No follow up claims',
  );
  if (bLines.length > 0) subtotalRow('SUB-TOTAL (Section B)', bLines);
  subtotalRow('GRAND TOTAL (A + B)', [...aLines, ...bLines]);

  // Section C
  ensure(220);
  sectionTitle('SECTION C — DYNAMIC CLAIMS', 'Miscellaneous claims and the amount payable.');
  const categoryTotals = new Map<string, number>();
  for (const line of detail.lines_c) {
    const category = normalizedCategory(line);
    categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + Number(line.amount));
  }
  const accommodation = detail.lines_c.find((line) => normalizedCategory(line) === 'ACCOMODATION');
  const specified = detail.lines_c.filter((line) => {
    const category = normalizedCategory(line);
    return category === 'SPECIFY' || category === 'DYNAMIC';
  });

  const cWidths = [USABLE_WIDTH - 210, 80, 50, 80];
  let cY = y;
  const cHeader = (): void => {
    if (cY + 16 > PAGE.height - PAGE.margin - 24) {
      doc.addPage();
      addedPage();
      cY = y;
    }
    doc.rect(PAGE.margin, cY, USABLE_WIDTH, 16).fill('#E5EAF3');
    ['ITEM', 'RATE', 'DAYS', 'AMOUNT'].forEach((label, index) => {
      const x = PAGE.margin + cWidths.slice(0, index).reduce((a, b) => a + b, 0);
      const width = cWidths[index] ?? 0;
      doc
        .font('Helvetica-Bold')
        .fontSize(6.2)
        .fillColor('#1F2937')
        .text(label, x + 2, cY + 4, { width: width - 4, align: index === 0 ? 'left' : 'right' });
    });
    cY += 16;
  };
  const cRow = (item: string, rate: string, days: string, amount: number): void => {
    if (cY + 13 > PAGE.height - PAGE.margin - 24) {
      doc.addPage();
      addedPage();
      cY = y;
      cHeader();
    }
    const cells = [item, rate, days, money(amount)];
    cells.forEach((cell, index) => {
      const x = PAGE.margin + cWidths.slice(0, index).reduce((a, b) => a + b, 0);
      const width = cWidths[index] ?? 0;
      doc
        .font('Helvetica')
        .fontSize(6.8)
        .fillColor('#111827')
        .text(cell, x + 2, cY + 4, { width: width - 4, align: index === 0 ? 'left' : 'right', ellipsis: true });
    });
    cY += 13;
    doc
      .moveTo(PAGE.margin, cY)
      .lineTo(PAGE.margin + USABLE_WIDTH, cY)
      .lineWidth(0.3)
      .strokeColor('#E5E7EB')
      .stroke();
  };

  cHeader();
  cRow(
    'ACCOMODATION',
    accommodation?.rate ? `@ RM ${money(accommodation.rate)}` : '',
    accommodation?.days ? `${accommodation.days} (DAYS)` : '',
    categoryTotals.get('ACCOMODATION') ?? 0,
  );
  cRow('HANDPHONE BILL', '', '', categoryTotals.get('HANDPHONE') ?? 0);
  cRow('MONTHLY PARKING FEES', '', '', categoryTotals.get('PARKING') ?? 0);
  if (specified.length === 0) {
    cRow('PLEASE SPECIFY', '', '', 0);
  } else {
    specified.forEach((line) => {
      cRow(`PLEASE SPECIFY: ${line.label ?? line.line_type ?? 'Misc'}`, '', '', Number(line.amount));
    });
  }
  cRow('(LESS) TRAVELLING ADVANCE', '', '', categoryTotals.get('ADVANCE') ?? 0);
  y = cY;

  const sectionCTotal = [...categoryTotals.values()].reduce((sum, value) => sum + value, 0);
  const advance = categoryTotals.get('ADVANCE') ?? 0;
  const specifiedTotal = (categoryTotals.get('SPECIFY') ?? 0) + (categoryTotals.get('DYNAMIC') ?? 0);

  // Keep the whole payable block together; if it does not fit, it starts the next page with its own heading.
  ensure(120);
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827').text('SECTION C — AMOUNT PAYABLE', PAGE.margin, y);
  y += 12;
  totalRow(
    'SUB-TOTAL (A + B)',
    aLines.reduce((sum, line) => sum + Number(line.amount), 0) +
      bLines.reduce((sum, line) => sum + Number(line.amount), 0),
  );
  totalRow('ACCOMODATION', categoryTotals.get('ACCOMODATION') ?? 0);
  totalRow('HANDPHONE BILL', categoryTotals.get('HANDPHONE') ?? 0);
  totalRow('MONTHLY PARKING FEES', categoryTotals.get('PARKING') ?? 0);
  totalRow('PLEASE SPECIFY', specifiedTotal);
  totalRow('(LESS) TRAVELLING ADVANCE', Math.abs(advance));
  totalRow(
    'AMOUNT PAYABLE',
    aLines.reduce((sum, line) => sum + Number(line.amount), 0) +
      bLines.reduce((sum, line) => sum + Number(line.amount), 0) +
      sectionCTotal,
    true,
  );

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
