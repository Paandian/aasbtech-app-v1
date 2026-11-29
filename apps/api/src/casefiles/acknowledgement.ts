import PDFDocument from 'pdfkit';

import { fileDisposition } from '../documents/file.js';
import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';


import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

/**
 * V3's acknowledgement letter (`components/pdf/acknowledgement.vue`), rendered server-side with PDFKit so the browser
 * never assembles a contract document. The wording, reference format and office footer are copied from V3; the page is
 * A4 portrait with the same Times New Roman hierarchy and 15 mm margin.
 */

const PAGE_MARGIN = 42.52; // 15 mm
const LABEL_X = PAGE_MARGIN;
const VALUE_X = PAGE_MARGIN + 78;
const BODY_WIDTH = 595.28 - PAGE_MARGIN * 2;

type InsurerAddress = {
  name: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  address_line_3: string | null;
};

const OFFICES: ReadonlyArray<{ label: string; address: string; contact: string }> = [
  {
    label: 'HEAD OFFICE',
    address: 'C-9-1, BLOCK C, 9TH FLOOR, MEGAN PHILEO AVENUE II, NO.12, JALAN YAP KWAN SENG, 50450 KUALA LUMPUR',
    contact: 'TEL : 03 - 21 666 330 (5 LINES) FAX : 03 - 21 666 110 E-MAIL : info@associatedadjusters.com',
  },
  {
    label: 'JOHOR BAHRU',
    address: 'O.53-03,BLOK B, JALAN PERMAS 11, BANDAR BARU PERMAS JAYA, 81750 JOHOR BAHRU, JOHOR DARUL TAKZIM.',
    contact: 'TEL : 07 - 386 1165 FAX : 07 - 386 1175 E-MAIL : johor@associatedadjusters.com',
  },
  {
    label: 'SG. PETANI',
    address: 'NO.99A, 1ST FLOOR, JALAN PENGKALAN, TAMAN PEKAN BARU, 08000 SG. PETANI, KEDAH DARUL AMAN.',
    contact: 'TEL : 04 - 4210100 FAX : 04 - 4252100.',
  },
  {
    label: 'KUANTAN',
    address: 'NO.25A,2ND FLOOR, JALAN TUN ISMAIL 9, JALAN TUN ISMAIL, 25000 KUANTAN, PAHANG DARUL MAKMUR.',
    contact: 'TEL : 09 - 5138001 FAX : 09 - 5148001',
  },
  {
    label: 'KOTA BHARU',
    address: 'Lot 235, 1st Floor, Kompleks Yakin, Jalan Gajah Mati, 15000 Kota Bahru, Kelantan Darul Naim.',
    contact: 'TEL : 09-7482002 FAX : 09-7483008',
  },
  {
    label: 'MELAKA:',
    address: 'NO.9-1,Jalan KSB 16, Taman Kota Syahbandar 75200, Melaka',
    contact: 'TEL: 06-2644389',
  },
  {
    label: 'KOTA KINABALU',
    address: 'B-3-6,3rd Floor, Tanjung Aru Plaza, Jalan Mat Salleh, 88100 Kota Kinabalu, Sabah.',
    contact: 'Tel : 088-261 330 Fax : 088-267 3307',
  },
  {
    label: 'KUCHING',
    address: '2ND FLOOR, NO 9 BANGUNAN AL-IDRUS COMMERCIAL CENTRE, JALAN SATOK, 93400 KUCHING SARAWAK.',
    contact: 'Tel : 082-236330 Fax : 082-237330',
  },
  {
    label: 'IPOH',
    address: 'No.3B GreenTown Utama Jalan Dato Seri Ahmad Said,30450, Ipoh Perak.',
    contact: 'Tel : 05-241 13580',
  },
  {
    label: 'PENANG',
    address: 'No.88-01-03 Second Floor, Elite Commercial Centre, Jalan Jelutong, 11600 Georgetown Penang.',
    contact: 'Tel : 04-288 9100',
  },
];

function dateText(value: Date | null | undefined): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(value);
}

function yearTwoDigits(value: Date): string {
  return String(new Date(value.getTime() + 8 * 3600_000).getUTCFullYear()).slice(-2);
}

/** V3 printed postcode + town on one line and the state on the next; the migration merged them into line 3. */
function addressLines(insurer: InsurerAddress): string[] {
  const lines: string[] = [];
  if (insurer.address_line_1) lines.push(insurer.address_line_1);
  if (insurer.address_line_2) lines.push(insurer.address_line_2);
  if (insurer.address_line_3) {
    const parts = insurer.address_line_3
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length >= 3) {
      const postcode = parts[parts.length - 1] ?? '';
      const town = parts[0] ?? '';
      const state = parts.slice(1, -1).join(', ');
      lines.push(`${postcode} ${town}`.trim());
      if (state) lines.push(state);
    } else {
      lines.push(insurer.address_line_3);
    }
  }
  return lines;
}

function buildReference(input: {
  id: bigint;
  createdAt: Date;
  departmentName: string | null;
  classificationCode: string | null;
  branchCode: string | null;
}): string {
  return `AA/${input.departmentName ?? ''}/${input.classificationCode ?? ''}/${String(input.id)}/${yearTwoDigits(
    input.createdAt,
  )}/${input.branchCode ?? ''}`;
}

function drawLine(doc: PDFKit.PDFDocument, y: number): void {
  doc
    .moveTo(LABEL_X, y)
    .lineTo(595.28 - PAGE_MARGIN, y)
    .lineWidth(0.75)
    .strokeColor('#000000')
    .stroke();
}

function drawFooter(doc: PDFKit.PDFDocument, startY: number): void {
  let y = startY;
  doc.font('Times-Roman').fontSize(6).fillColor('#000000');
  for (const office of OFFICES) {
    if (y > doc.page.height - PAGE_MARGIN - 20) {
      doc.addPage();
      y = PAGE_MARGIN;
    }
    doc.font('Times-Roman').fontSize(6).text(office.label, LABEL_X, y, { width: 52, lineBreak: false });
    const addressHeight = doc.heightOfString(office.address, { width: BODY_WIDTH - 58 });
    doc.text(`: ${office.address}`, LABEL_X + 58, y, { width: BODY_WIDTH - 58 });
    doc.text(`  ${office.contact}`, LABEL_X + 58, y + addressHeight + 0.5, { width: BODY_WIDTH - 58 });
    y += addressHeight + doc.heightOfString(office.contact, { width: BODY_WIDTH - 58 }) + 2.2;
  }
}

export type AcknowledgementService = {
  build(auth: AuthContext, id: bigint): Promise<{ buffer: Buffer; filename: string; disposition: string }>;
};

export function createAcknowledgementService(prisma: PrismaClient): AcknowledgementService {
  return {
    async build(auth, id) {
      const file = await prisma.casefile.findFirst({
        where: {
          id,
          tenant_id: auth.tenant_id,
          deleted_at: null,
          ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
        },
        select: {
          id: true,
          created_at: true,
          claim_no: true,
          vehicle_no: true,
          date_of_loss: true,
          place_of_loss: true,
          insured_name: true,
          received_at: true,
          insurer_assigned_at: true,
          department: { select: { name: true } },
          file_classification: { select: { code: true } },
          branch: { select: { code: true } },
          state: { select: { name: true } },
          insurer: {
            select: {
              name: true,
              address_line_1: true,
              address_line_2: true,
              address_line_3: true,
            },
          },
        },
      });
      if (!file) throw AppError.notFound('Casefile not found');

      const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: PAGE_MARGIN });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      const finished = new Promise<void>((resolve, reject) => {
        doc.on('end', resolve);
        doc.on('error', reject);
      });

      let y = PAGE_MARGIN;

      doc.font('Times-Bold').fontSize(19).fillColor('#000000').text('ASSOCIATED', LABEL_X, y, { lineBreak: false });
      y += 22;
      doc.font('Times-Bold').fontSize(19).text('ADJUSTERS SDN BHD', LABEL_X, y, { lineBreak: false, continued: true });
      doc.font('Times-Bold').fontSize(7.5).text(' ( CO. NO. 30757-A)', { continued: false });
      y += 22;

      const reference = buildReference({
        id: file.id,
        createdAt: file.created_at,
        departmentName: file.department?.name ?? null,
        classificationCode: file.file_classification?.code ?? null,
        branchCode: file.branch?.code ?? null,
      });
      const refRows: Array<[string, string]> = [
        ['YOUR REF', file.claim_no ?? ''],
        ['OUR REF', reference],
        ['DATE', dateText(file.created_at)],
      ];
      for (const [label, value] of refRows) {
        doc.font('Times-Roman').fontSize(10).text(label, LABEL_X, y, { width: 70, lineBreak: false });
        doc.text(`: ${value}`, VALUE_X, y, { width: BODY_WIDTH - 78 });
        y += 13;
      }

      y += 10;
      doc.font('Times-Roman').fontSize(11).text('THE CLAIMS MANAGER,', LABEL_X, y);
      y += 14;
      const insurerName = file.insurer?.name ?? '';
      doc.font('Times-Bold').fontSize(11);
      const nameHeight = doc.heightOfString(insurerName, { width: BODY_WIDTH });
      doc.text(insurerName, LABEL_X, y, { width: BODY_WIDTH });
      y += nameHeight + 2;
      doc.font('Times-Roman').fontSize(11);
      for (const raw of addressLines({
        name: file.insurer?.name ?? null,
        address_line_1: file.insurer?.address_line_1 ?? null,
        address_line_2: file.insurer?.address_line_2 ?? null,
        address_line_3: file.insurer?.address_line_3 ?? null,
      })) {
        for (const line of raw
          .split(/\r?\n/)
          .map((part) => part.trim())
          .filter(Boolean)) {
          const height = doc.heightOfString(line, { width: BODY_WIDTH });
          doc.text(line, LABEL_X, y, { width: BODY_WIDTH });
          y += height + 1;
        }
      }

      y += 18;
      doc.font('Times-Roman').fontSize(11).text('DEAR SIR/ MADAM,', LABEL_X, y);
      y += 15;
      doc.font('Times-Bold').fontSize(11).text('RE : ACKNOWLEDGEMENT OF ASSIGNMENT', LABEL_X, y);
      y += 18;

      const detailRows: Array<[string, string]> = [
        ['VEHICLE NO', (file.vehicle_no ?? '').toUpperCase()],
        ['DATE OF LOSS', dateText(file.date_of_loss)],
        [
          'PLACE OF LOSS',
          file.place_of_loss ? `${file.place_of_loss}${file.state?.name ? `, ${file.state.name}` : ''}` : '',
        ],
        ['INSURED', file.insured_name ?? ''],
        ['ASSIGNMENT DATE', dateText(file.received_at ?? file.insurer_assigned_at)],
      ];
      for (const [label, value] of detailRows) {
        doc.font('Times-Roman').fontSize(10).text(label, LABEL_X, y, { width: 110, lineBreak: false });
        const height = doc.heightOfString(`: ${value}`, { width: BODY_WIDTH - 110 });
        doc.text(`: ${value}`, LABEL_X + 110, y, { width: BODY_WIDTH - 110 });
        y += Math.max(13, height + 1);
      }

      y += 6;
      drawLine(doc, y);
      y += 12;

      const paragraphs = [
        'We acknowledge receipt of your assignment pertaining to the above matter.',
        'We thank you for your support and shall forward our report in connection with the above as soon as we finalised the same.',
        'In the meantime, kindly bear with us a while.',
      ];
      doc.font('Times-Roman').fontSize(11);
      for (const paragraph of paragraphs) {
        const height = doc.heightOfString(paragraph, { width: BODY_WIDTH });
        doc.text(paragraph, LABEL_X, y, { width: BODY_WIDTH });
        y += height + 9;
      }
      doc.font('Times-Bold').fontSize(11).text('" Ensuring you of our best services at all time ".', LABEL_X, y);
      y += 16;
      doc.font('Times-Roman').fontSize(11).text('Thank you.', LABEL_X, y);
      y += 20;
      doc.font('Times-Bold').fontSize(11).text('ASSOCIATED ADJUSTERS SDN BHD', LABEL_X, y);
      y += 13;
      doc.font('Times-Roman').fontSize(8).text('*No signature required as it is computer generated.', LABEL_X, y);
      y += 18;

      drawFooter(doc, y);
      doc.end();
      await finished;

      const filename = `${file.vehicle_no ?? file.claim_no ?? 'acknowledgement'}.pdf`;
      return {
        buffer: Buffer.concat(chunks),
        filename,
        disposition: fileDisposition(filename),
      };
    },
  };
}
