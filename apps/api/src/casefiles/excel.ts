import ExcelJS from 'exceljs';

/**
 * The V3 "File Report" workbook, reproduced for Detail-Search. Column order, widths, title/filter rows, fills and
 * borders follow `aasbtech-v3/do-backend-v3/app/controllers/casefile.controller.js` so an exported file is familiar
 * to the people who used the old report.
 */

export type ExportRow = {
  handler: string;
  claimNo: string;
  insuredName: string;
  vehicleNo: string;
  insurer: string;
  claimType: string;
  branch: string;
  department: string;
  fileClassification: string;
  adjuster: string;
  aasbRef: string;
  dateOfAssign: string;
  dateOfLoss: string;
  days: number;
  acknowledgementDate: string;
  submissionDate: string;
  status: string;
  invoiceNo: string;
  invoiceTotal: number | '';
};

const HEADERS = [
  'NO.',
  'CLAIMS HANDLER',
  "INSURER'S REF",
  'INSURED NAME',
  'VEHICLE NO',
  'INSURER',
  'CLAIM TYPE',
  'BRANCH',
  'DEPARTMENT',
  'FILE CLASSIFICATION',
  'ADJUSTER',
  'AASB REF',
  'DATE OF ASSIGNMENT',
  'DATE OF LOSS',
  'DAYS',
  'ADJUSTER ACKNOWLEDGEMENT DATE',
  'REPORT SUBMISSION DATE',
  'STATUS',
  'INVOICE NUMBER',
  'INVOICE AMOUNT',
] as const;

const WIDTHS = [
  8.66, 29.78, 22.44, 35.22, 15.55, 39.66, 15.55, 12.55, 17.22, 23.22, 14, 32.44, 24.66, 17.22, 9.89, 38.33, 28.78,
  16.11, 20.78, 21.11,
] as const;

const STAGE_LABELS: Record<string, string> = {
  NEW: 'NEW',
  PEND: 'PENDING DOCUMENTS',
  BRAC: 'BRANCH ACCEPTANCE',
  ADAC: 'ADJUSTER ACCEPTANCE',
  INVE: 'UNDER INVESTIGATION',
  PEDI: 'PENDING EDITING',
  EDAC: 'EDITOR ACCEPTANCE',
  EDI: 'EDITING',
  PAPP: 'PENDING APPROVAL',
  HOLD: 'APPROVAL ON HOLD',
  PFORM: 'PENDING FORMATTING',
  CLERK: 'CLERK ACCEPTANCE',
  FOIN: 'FORMATTING AND INVOICING',
  INFI: 'INVOICING AND FINALISATION',
  DISP: 'DISPATCH',
  PDISP: 'PENDING DISPATCH',
  CLO: 'CLOSED',
  CANC: 'CANCELLED',
};

export function exportStageLabel(code: string | null): string {
  if (!code) return '';
  return STAGE_LABELS[code] ?? code.toUpperCase();
}

const THIN = { style: 'thin' as const };

export async function buildCasefileWorkbook(
  rows: readonly ExportRow[],
  filterLine: string,
  reportDate: Date,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('File Report');

  sheet.columns = WIDTHS.map((width) => ({ width }));

  const dateText = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(reportDate);

  const lastRow = rows.length + 4;
  const title = `AASB FILE REPORT | ${dateText} | TOTAL: ${String(rows.length)}`;

  // V3 merges A1:S1 and A2:S2 (not T), and freezes the four header rows.
  sheet.mergeCells('A1:S1');
  const titleCell = sheet.getCell('A1');
  titleCell.value =
    rows.length > 0
      ? { formula: `"AASB FILE REPORT | ${dateText} | TOTAL: " & SUBTOTAL(3,B5:B${String(lastRow)})`, result: title }
      : title;
  titleCell.font = { name: 'Calibri', size: 16, bold: true };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 21;

  sheet.mergeCells('A2:S2');
  const filterCell = sheet.getCell('A2');
  filterCell.value = filterLine;
  filterCell.font = { name: 'Calibri', size: 11, italic: true };
  filterCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  const filterLength = filterLine.length;
  sheet.getRow(2).height = filterLength > 120 ? 40 : filterLength > 60 ? 28 : 20;

  sheet.addRow([]);

  const header = sheet.addRow([...HEADERS]);
  header.font = { name: 'Calibri', size: 11, bold: true };
  header.alignment = { vertical: 'middle', horizontal: 'center' };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEEFF' } };
    cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    cell.value = String(cell.value).toUpperCase();
  });

  sheet.autoFilter = { from: 'A4', to: 'T4' };

  rows.forEach((data, index) => {
    const excelRow = index + 5;
    const row = sheet.addRow([
      {
        formula: `IF(COUNTA(B${String(excelRow)}:T${String(excelRow)})=0,"",SUBTOTAL(3,$B$5:B${String(excelRow)}))`,
        result: index + 1,
      },
      data.handler,
      data.claimNo,
      data.insuredName,
      data.vehicleNo,
      data.insurer,
      data.claimType,
      data.branch,
      data.department,
      data.fileClassification,
      data.adjuster,
      data.aasbRef,
      data.dateOfAssign,
      data.dateOfLoss,
      data.days,
      data.acknowledgementDate,
      data.submissionDate,
      data.status,
      data.invoiceNo,
      data.invoiceTotal,
    ]);

    row.font = { name: 'Calibri', size: 11 };
    row.alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    });
  });

  sheet.views = [{ state: 'frozen', ySplit: 4 }];

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
