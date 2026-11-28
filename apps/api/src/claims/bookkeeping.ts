import type { ClaimBookkeepingRow, ClaimBookkeepingTotals } from '@aasb/contracts';

/** Claim total, paid total and the unpaid remainder for the filtered register. */
export function bookkeepingTotals(rows: ClaimBookkeepingRow[]): ClaimBookkeepingTotals {
  let claimTotal = 0;
  let paidTotal = 0;
  let outstandingTotal = 0;
  for (const row of rows) {
    const claim = Number(row.claim_total);
    const paid = Number(row.paid_amount);
    claimTotal += claim;
    paidTotal += paid;
    outstandingTotal += Math.max(claim - paid, 0);
  }
  return {
    claim_total: claimTotal.toFixed(2),
    paid_total: paidTotal.toFixed(2),
    outstanding_total: outstandingTotal.toFixed(2),
  };
}
