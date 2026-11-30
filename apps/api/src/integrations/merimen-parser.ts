import { parse } from 'csv-parse/sync';

/**
 * The V3 Merimen CSV contract, with the header aliases found in the live sample. V3 used `csv-parse` with `columns: true`;
 * its validation accepted one bad row by rejecting the whole file. V4 keeps that rule and normalises the values the
 * review/create step needs.
 */

export type MerimenRow = {
  claimAction: string;
  merimenCaseId: string;
  claimType: string;
  insuranceClaimNo: string;
  insuredName: string;
  insuredIdNo: string;
  insuredTel: string;
  insuredVehRegNo: string;
  dateOfLoss: string;
  timeOfLoss: string;
  policyCoverNoteNo: string;
  repairerName: string;
  handlingInsurer: string;
  claimantInsurer: string;
  assignmentDate: string | null;
  cancellationDate: string | null;
  editingDate: string | null;
  adjAsgRemarks: string;
  placeOfLoss: string;
  placeOfLossPostcode: string;
  recommendedReserve: number;
  adjProviFee: number;
  policeReportDate: string | null;
  policeReportTime: string | null;
};

export type MerimenParseResult = {
  rows: MerimenRow[];
  errors: string[];
};

const DATE_FORMATS = ['DD/MM/YYYY', 'YYYY-MM-DD', 'D/M/YYYY', 'DD-MM-YYYY'] as const;
const TIME_FORMATS = ['HH:mm', 'H:mm', 'HH:mm:ss'] as const;

function normaliseHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Headers are matched on letters/digits only, so `Recmd''ed Resv` and `Recmd'ed Resv` are the same field. */
const ALIASES: Record<string, string> = {
  claimaction: 'claimAction',
  merimencaseid: 'merimenCaseId',
  claimtype: 'claimType',
  insuranceclaimno: 'insuranceClaimNo',
  insuredname: 'insuredName',
  insuredidno: 'insuredIdNo',
  insuredtel: 'insuredTel',
  insuredvehregno: 'insuredVehRegNo',
  dateofloss: 'dateOfLoss',
  timeofloss: 'timeOfLoss',
  policycovernoteno: 'policyCoverNoteNo',
  repairername: 'repairerName',
  handlinginsurer: 'handlingInsurer',
  claimantinsurer: 'claimantInsurer',
  assignmentdate: 'assignmentDate',
  cancellationdate: 'cancellationDate',
  editingdate: 'editingDate',
  adjasgremarks: 'adjAsgRemarks',
  placeofloss: 'placeOfLoss',
  placeoflosspostcode: 'placeOfLossPostcode',
  recmdedresv: 'recommendedReserve',
  recommendedreserve: 'recommendedReserve',
  adjprovifee: 'adjProviFee',
  policereportdate: 'policeReportDate',
  policereporttime: 'policeReportTime',
};

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function parseDate(value: string): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$|^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const [, day, month, year, isoYear, isoMonth, isoDay] = match;
  const y = Number(year ?? isoYear);
  const m = Number(month ?? isoMonth);
  const d = Number(day ?? isoDay);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return `${String(y)}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseTime(value: string): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
}

/** V3 accepted a valid date even when the time was malformed; the date part is what the casefile needs. */
function parseDateTimeDate(value: string): string | null {
  if (!value) return null;
  const datePart = value.trim().split(/\s+/)[0] ?? '';
  return parseDate(datePart);
}

function number(value: string): number {
  const parsed = Number(value.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function rowValue(row: Record<string, unknown>, key: string): string {
  const normalised = normaliseHeader(key);
  const target = ALIASES[normalised];
  return target ? text(row[key]) : '';
}

function mappedRow(raw: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(raw)) {
    const target = ALIASES[normaliseHeader(key)];
    if (target) result[target] = text(raw[key]);
  }
  return result;
}

export function parseMerimenCsv(buffer: Buffer): MerimenParseResult {
  let records: Record<string, unknown>[];
  try {
    records = parse(buffer, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_column_count: true,
      relax_quotes: true,
    }) as Record<string, unknown>[];
  } catch (error) {
    return { rows: [], errors: [error instanceof Error ? error.message : 'CSV could not be parsed'] };
  }

  const rows: MerimenRow[] = [];
  const errors: string[] = [];

  records.forEach((raw, index) => {
    const row = mappedRow(raw);
    const rowNumber = index + 2; // header is row 1
    const merimenCaseId = row['merimenCaseId'] ?? '';
    const dateOfLoss = parseDate(row['dateOfLoss'] ?? '');
    const timeOfLoss = parseTime(row['timeOfLoss'] ?? '');

    if (!merimenCaseId) errors.push(`Row ${String(rowNumber)}: Missing Merimen Case ID`);
    if (!row['dateOfLoss']) errors.push(`Row ${String(rowNumber)}: Missing Date of Loss`);
    else if (dateOfLoss === null)
      errors.push(`Row ${String(rowNumber)}: Invalid Date of Loss format: ${row['dateOfLoss'] ?? ''}`);
    if (!row['timeOfLoss']) errors.push(`Row ${String(rowNumber)}: Missing Time of Loss`);
    else if (timeOfLoss === null)
      errors.push(`Row ${String(rowNumber)}: Invalid Time of Loss format: ${row['timeOfLoss'] ?? ''}`);
    if (dateOfLoss === null || timeOfLoss === null) return;

    const place = row['placeOfLoss'] ?? row['placeOfLossPostcode'] ?? '';
    const postcodeMatch = place.match(/\b(\d{5})\b/);

    rows.push({
      claimAction: row['claimAction'] ?? '',
      merimenCaseId,
      claimType: row['claimType'] ?? '',
      insuranceClaimNo: row['insuranceClaimNo'] ?? '',
      insuredName: row['insuredName'] ?? '',
      insuredIdNo: row['insuredIdNo'] ?? '',
      insuredTel: row['insuredTel'] ?? '',
      insuredVehRegNo: row['insuredVehRegNo'] ?? '',
      dateOfLoss,
      timeOfLoss,
      policyCoverNoteNo: row['policyCoverNoteNo'] ?? '',
      repairerName: row['repairerName'] ?? '',
      handlingInsurer: row['handlingInsurer'] ?? '',
      claimantInsurer: row['claimantInsurer'] ?? '',
      assignmentDate: parseDateTimeDate(row['assignmentDate'] ?? ''),
      cancellationDate: parseDateTimeDate(row['cancellationDate'] ?? ''),
      editingDate: parseDateTimeDate(row['editingDate'] ?? ''),
      adjAsgRemarks: row['adjAsgRemarks'] ?? '',
      placeOfLoss: place,
      placeOfLossPostcode: postcodeMatch?.[1] ?? '',
      recommendedReserve: number(row['recommendedReserve'] ?? ''),
      adjProviFee: number(row['adjProviFee'] ?? ''),
      policeReportDate: parseDate(row['policeReportDate'] ?? ''),
      policeReportTime: parseTime(row['policeReportTime'] ?? ''),
    });
  });

  return { rows, errors };
}

export function merimenDedupeKey(tenantId: bigint, row: MerimenRow): string {
  return `${String(tenantId)}:${row.merimenCaseId}:${row.insuranceClaimNo}:${row.claimAction}`;
}

/** Exported for the tests that pin the V3 header/date quirks. */
export const MERIMEN_DATE_FORMATS = DATE_FORMATS;
export const MERIMEN_TIME_FORMATS = TIME_FORMATS;
export { rowValue };
