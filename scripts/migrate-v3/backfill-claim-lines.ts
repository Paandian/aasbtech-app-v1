import '../../apps/api/src/env-file.js';

import { createPrismaClient } from '../../apps/api/src/db/prisma.js';

/**
 * Backfill the eight Section A components (and the reference columns) on migrated `monthly_claim_line` rows.
 * The V3 migration stored the line amount only; the V3 claim rows still hold the breakdown. Idempotent: rows with a
 * non-zero breakdown are left alone, and only null reference columns are filled.
 *
 *   pnpm exec tsx scripts/migrate-v3/backfill-claim-lines.ts
 *   pnpm exec tsx scripts/migrate-v3/backfill-claim-lines.ts --dry-run
 */
const dryRun = process.argv.includes('--dry-run');
const prisma = createPrismaClient();

const lines = await prisma.monthlyClaimLine.findMany({
  where: { section: 'A', casefile_id: { not: null } },
  select: {
    id: true,
    group_id: true,
    casefile_id: true,
    amount: true,
    claim_type: true,
    file_no: true,
    invoice_no: true,
    invoice_amount: true,
    adj_fees: true,
    vehicle_no: true,
    insurer_name: true,
    place_of_loss: true,
    trav_mileage: true,
    additional: true,
    sd_stamps: true,
    medical_report: true,
    police_doc: true,
    jpj_doc: true,
    misc: true,
    typing: true,
    created_at: true,
    group: { select: { adjuster_id: true } },
  },
});

const casefiles = await prisma.casefile.findMany({
  where: { id: { in: [...new Set(lines.flatMap((line) => (line.casefile_id === null ? [] : [line.casefile_id])))] } },
  select: {
    id: true,
    vehicle_no: true,
    place_of_loss: true,
    department: { select: { name: true } },
    file_classification: { select: { code: true } },
    insurer: { select: { name: true } },
  },
});
const casefileById = new Map(casefiles.map((file) => [String(file.id), file]));

let updated = 0;
let skipped = 0;
let componentsFilled = 0;
let mismatches = 0;
const mismatchExamples: string[] = [];

for (const line of lines) {
  if (line.casefile_id === null) continue;
  const legacyCandidates = await prisma.legacyClaim.findMany({
    where: {
      case_id: line.casefile_id,
      claim_monthly_id: line.group_id,
      adjuster_id: line.group.adjuster_id,
    },
    orderBy: { id: 'desc' },
  });
  const legacy =
    legacyCandidates.find(
      (candidate) =>
        candidate.created_at !== null && Math.abs(candidate.created_at.getTime() - line.created_at.getTime()) < 2000,
    ) ??
    legacyCandidates.find((candidate) => line.invoice_no !== null && candidate.invoice_no === line.invoice_no) ??
    legacyCandidates[0];
  if (!legacy) {
    skipped += 1;
    continue;
  }

  const componentValues = [
    legacy.mileage,
    legacy.additional,
    legacy.sd_stamps,
    legacy.medical_report,
    legacy.police_doc,
    legacy.jpj_doc,
    legacy.misc,
    legacy.typing,
  ].map((value) => Number(value ?? 0));
  const componentTotal = componentValues.reduce((sum, value) => sum + value, 0);
  const component = (index: number): string => (componentValues[index] ?? 0).toFixed(2);
  const componentsAreZero =
    Number(line.trav_mileage) === 0 &&
    Number(line.additional) === 0 &&
    Number(line.sd_stamps) === 0 &&
    Number(line.medical_report) === 0 &&
    Number(line.police_doc) === 0 &&
    Number(line.jpj_doc) === 0 &&
    Number(line.misc) === 0 &&
    Number(line.typing) === 0;
  const fillComponents = componentsAreZero && Number(line.amount) !== 0;
  if (fillComponents) componentsFilled += 1;
  if (fillComponents && Math.abs(componentTotal - Number(line.amount)) > 0.005) {
    mismatches += 1;
    if (mismatchExamples.length < 5) {
      mismatchExamples.push(
        `line ${String(line.id)} group ${String(line.group_id)} amount ${line.amount.toFixed(2)} components ${componentTotal.toFixed(2)}`,
      );
    }
  }

  const casefile = casefileById.get(String(line.casefile_id));
  const casefileType =
    [casefile?.department?.name, casefile?.file_classification?.code].filter(Boolean).join('/') || null;
  const adjFees =
    legacy.fee_note && /^\d+(\.\d{1,2})?$/.test(legacy.fee_note.trim()) ? Number(legacy.fee_note).toFixed(2) : null;

  const data = {
    ...(fillComponents
      ? {
          trav_mileage: component(0),
          additional: component(1),
          sd_stamps: component(2),
          medical_report: component(3),
          police_doc: component(4),
          jpj_doc: component(5),
          misc: component(6),
          typing: component(7),
          amount: componentTotal.toFixed(2),
        }
      : {}),
    ...(casefileType !== null &&
    (line.claim_type === null || line.claim_type === 'INITIAL' || line.claim_type === 'FOLLOW UP')
      ? { claim_type: casefileType }
      : {}),
    ...(line.file_no === null ? { file_no: String(line.casefile_id) } : {}),
    ...(line.invoice_no === null && legacy.invoice_no !== null ? { invoice_no: legacy.invoice_no } : {}),
    ...(line.invoice_amount === null && legacy.invoice_total !== null
      ? { invoice_amount: legacy.invoice_total.toFixed(2) }
      : {}),
    ...(line.adj_fees === null && adjFees !== null ? { adj_fees: adjFees } : {}),
    ...(line.vehicle_no === null && casefile?.vehicle_no ? { vehicle_no: casefile.vehicle_no } : {}),
    ...(line.insurer_name === null && casefile?.insurer?.name ? { insurer_name: casefile.insurer.name } : {}),
    ...(line.place_of_loss === null && casefile?.place_of_loss ? { place_of_loss: casefile.place_of_loss } : {}),
  };

  if (Object.keys(data).length === 0) {
    skipped += 1;
    continue;
  }
  if (!dryRun) await prisma.monthlyClaimLine.update({ where: { id: line.id }, data });
  updated += 1;
}

console.log(
  `${dryRun ? '[dry-run] ' : ''}claim lines: ${lines.length}, updated: ${updated}, components filled: ${componentsFilled}, skipped: ${skipped}, amount mismatches: ${mismatches}`,
);
if (mismatchExamples.length > 0) {
  console.log('First mismatches (the stored line amount differs from the V3 component sum):');
  for (const example of mismatchExamples) console.log(`  ${example}`);
}
await prisma.$disconnect();
