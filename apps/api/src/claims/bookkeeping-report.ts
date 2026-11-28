import PDFDocument from 'pdfkit';

import type { ClaimBookkeepingRow, ClaimBookkeepingTotals, ClaimGroupStatus } from '@aasb/contracts';

const PAGE = { width: 841.89, height: 595.28, margin: 28 };
const USABLE_WIDTH = PAGE.width - PAGE.margin * 2;
const COLUMNS = [
  'Invoice month',
  'Adjuster',
  'Branch',
  'Status',
  'Claim total',
  'Amount payable',
  'Paid amount',
  'Receipt no.',
  'Paid date',
  'Proof',
];
const WIDTHS = [48, 110, 80, 85, 68, 68, 62, 80, 58, 38];

const STATUS_TEXT: Record<ClaimGroupStatus, string> = {
  'PRE-DRAFT': 'Pre-draft',
  DRAFT: 'Draft',
  MANAGER_REVIEW: 'Manager review',
  MANAGER_APPROVED: 'Manager approved',
  PAYROLL_CLERK_REVIEW: 'Clerk review',
  PAYROLL_CLERK_APPROVED: 'Clerk approved',
  PAYROLL_MANAGER_REVIEW: 'Payroll manager review',
  PAID: 'Paid',
  QUERIED: 'Queried',
  REJECTED: 'Rejected',
  PENDING: 'Pending',
  TRANSFERRED: 'Transferred',
};

export function bookkeepingStatusText(status: ClaimGroupStatus): string {
  return STATUS_TEXT[status];
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function bookkeepingCsv(rows: ClaimBookkeepingRow[], totals: ClaimBookkeepingTotals): string {
  const lines = [
    COLUMNS.map(csvCell).join(','),
    ...rows.map((row) =>
      [
        row.month,
        row.adjuster_name,
        row.branch_name ?? '',
        bookkeepingStatusText(row.status),
        row.claim_total,
        row.amount_payable,
        row.paid_amount,
        row.receipt_no ?? '',
        row.paid_at === null ? '' : shortDate(row.paid_at),
        row.payment_proof ? 'Yes' : 'No',
      ]
        .map(csvCell)
        .join(','),
    ),
    ['TOTAL', '', '', '', totals.claim_total, totals.claim_total, totals.paid_total, '', '', ''].map(csvCell).join(','),
  ];
  return lines.join('\r\n');
}

export function bookkeepingFileName(from: string | undefined, to: string | undefined, ext: string): string {
  const start = from ?? 'all';
  const end = to ?? 'all';
  return `Claims_Bookkeeping_${start}_${end}.${ext}`;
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

function money(value: string): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  const [whole, fraction] = Math.abs(number).toFixed(2).split('.');
  const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${number < 0 ? '-' : ''}${grouped}.${fraction}`;
}

/** A4 landscape bookkeeping register with repeated headers, totals and page footers. */
export async function buildBookkeepingReport(input: {
  tenantName: string;
  rows: ClaimBookkeepingRow[];
  totals: ClaimBookkeepingTotals;
  filterLine: string;
}): Promise<Buffer> {
  const { tenantName, rows, totals, filterLine } = input;
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: PAGE.margin, bottom: 4, left: PAGE.margin, right: PAGE.margin },
    bufferPages: true,
  });
  const widths = WIDTHS.map((width) => (width / WIDTHS.reduce((a, b) => a + b, 0)) * USABLE_WIDTH);
  let y = PAGE.margin;

  const header = (): void => {
    y = PAGE.margin;
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#111827')
      .text(tenantName.toUpperCase(), PAGE.margin, y, { width: USABLE_WIDTH, lineBreak: false });
    y += 15;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text('CLAIMS BOOKKEEPING', PAGE.margin, y);
    y += 13;
    doc.font('Helvetica').fontSize(7.5).fillColor('#374151').text(filterLine, PAGE.margin, y, { width: USABLE_WIDTH });
    y += 12;
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#374151')
      .text(
        `Claim total: ${money(totals.claim_total)}    Paid: ${money(totals.paid_total)}    Outstanding: ${money(totals.outstanding_total)}`,
        PAGE.margin,
        y,
        { width: USABLE_WIDTH },
      );
    y += 15;
  };

  const tableHeader = (): void => {
    if (y + 18 > PAGE.height - PAGE.margin - 24) {
      doc.addPage();
      header();
    }
    doc.rect(PAGE.margin, y, USABLE_WIDTH, 18).fill('#E5EAF3');
    let x = PAGE.margin;
    COLUMNS.forEach((column, index) => {
      const width = widths[index] ?? 0;
      doc
        .font('Helvetica-Bold')
        .fontSize(6)
        .fillColor('#1F2937')
        .text(column, x + 2, y + 4, { width: width - 4, height: 12, ellipsis: true });
      x += width;
    });
    y += 18;
  };

  const row = (cells: string[], shade: boolean, bold = false): void => {
    const height = 11.5;
    if (y + height > PAGE.height - PAGE.margin - 24) {
      doc.addPage();
      header();
      tableHeader();
    }
    if (shade) doc.rect(PAGE.margin, y, USABLE_WIDTH, height).fill('#F9FAFB');
    let x = PAGE.margin;
    cells.forEach((cell, index) => {
      const width = widths[index] ?? 0;
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(6.1)
        .fillColor('#111827')
        .text(cell, x + 2, y + 3, {
          width: width - 4,
          height: height - 3,
          ellipsis: true,
          lineBreak: false,
          align: index >= 4 && index <= 6 ? 'right' : 'left',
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

  header();
  tableHeader();
  rows.forEach((record, index) => {
    row(
      [
        record.month,
        record.adjuster_name,
        record.branch_name ?? '—',
        bookkeepingStatusText(record.status),
        money(record.claim_total),
        money(record.amount_payable),
        money(record.paid_amount),
        record.receipt_no ?? '—',
        record.paid_at === null ? '—' : shortDate(record.paid_at),
        record.payment_proof ? 'Yes' : 'No',
      ],
      index % 2 === 1,
    );
  });
  if (rows.length === 0) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(7)
      .fillColor('#6B7280')
      .text('No rows match the filter.', PAGE.margin + 4, y + 3);
    y += 14;
  }
  row(
    ['TOTAL', '', '', '', money(totals.claim_total), money(totals.claim_total), money(totals.paid_total), '', '', ''],
    false,
    true,
  );

  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    doc.y = 0;
    doc
      .font('Helvetica')
      .fontSize(6)
      .fillColor('#6B7280')
      .text(
        `Generated ${shortDate(new Date().toISOString())} · Page ${String(index + 1)} of ${String(range.count)}`,
        PAGE.margin,
        PAGE.height - PAGE.margin + 8,
        {
          width: USABLE_WIDTH,
          align: 'right',
          lineBreak: false,
        },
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
