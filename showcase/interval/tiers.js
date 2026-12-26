// The tier ladder, cheapest lever first: grain resolution, then the waterfall's row count, then
// the hairlines' echoes. The tier never changes the copy, the ledger or the still's subject.

export function chooseTier({ memory = 8, cores = 8 } = {}) {
  const ram = Number(memory);
  const cpu = Number(cores);
  if (Number.isFinite(ram) && ram > 0 && ram <= 4) return 'low';
  if (Number.isFinite(cpu) && cpu > 0 && cpu <= 4) return 'low';
  return 'high';
}

export function tierLadder(tier) {
  const low = tier === 'low';
  return {
    tier: low ? 'low' : 'high',
    grainScale: low ? 0.5 : 1,
    waterfallRows: low ? 1800 : 3600,
    hairlineEchoes: low ? 2 : 4,
  };
}

/** What the page reports about its tier without naming the engine in copy. */
export function tierReport(tier) {
  const ladder = tierLadder(tier);
  return { tier: ladder.tier, grainScale: ladder.grainScale, rows: ladder.waterfallRows, echoes: ladder.hairlineEchoes };
}
