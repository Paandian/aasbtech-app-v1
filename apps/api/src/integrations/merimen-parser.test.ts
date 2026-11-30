import { describe, expect, it } from 'vitest';

import { merimenDedupeKey, parseMerimenCsv } from './merimen-parser.js';

const HEADER =
  "Claim Action,Merimen Case ID,Claim Type,Insurance Claim No,Insured Name,Insured ID No.,Insured Tel,Insured VehRegNo,Date of Loss,Time of Loss,Policy/Cover Note No,Repairer Name,Handling Insurer,Claimant Insurer,Assignment Date,Cancellation Date,Editing Date,Adj Asg. Remarks,Place of Loss,Recmd''ed Resv,Adj. Provi. Fee,Police Report Date,Police Report Time";

function csv(...rows: string[]): Buffer {
  return Buffer.from([HEADER, ...rows].join('\n'), 'utf8');
}

const ROW =
  'Edited,20773736,OD,03681539,LOO YOKE CHAI,600909-10-6333,0122276635,WYJ9899,29/03/2026,07:00,80229856,Target Orion Corporation Sdn Bhd,MSIG INSURANCE (MALAYSIA) BHD,,21/04/2026 00:0,,,21/04/2026 00:0,50000 JALAN KUCHING,674.0000,,30/03/2026,00:00';

describe('parseMerimenCsv', () => {
  it("reads the V3 headers, including the doubled apostrophe in Recmd''ed Resv", () => {
    const result = parseMerimenCsv(csv(ROW));
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      claimAction: 'Edited',
      merimenCaseId: '20773736',
      claimType: 'OD',
      insuranceClaimNo: '03681539',
      insuredVehRegNo: 'WYJ9899',
      dateOfLoss: '2026-03-29',
      timeOfLoss: '07:00:00',
      assignmentDate: '2026-04-21',
      placeOfLoss: '50000 JALAN KUCHING',
      placeOfLossPostcode: '50000',
      recommendedReserve: 674,
      policeReportDate: '2026-03-30',
      policeReportTime: '00:00:00',
    });
  });

  it('rejects a whole file when a row has no case id or a bad date', () => {
    const missingId = ROW.replace('20773736', '');
    const badDate = ROW.replace('29/03/2026', '31/02/2026');
    expect(parseMerimenCsv(csv(missingId)).errors[0]).toContain('Missing Merimen Case ID');
    expect(parseMerimenCsv(csv(badDate)).errors[0]).toContain('Invalid Date of Loss');
  });

  it('builds a stable idempotency key from tenant, case, claim and action', () => {
    const row = parseMerimenCsv(csv(ROW)).rows[0];
    expect(row).toBeDefined();
    if (!row) return;
    expect(merimenDedupeKey(1n, row)).toBe('1:20773736:03681539:Edited');
  });
});
