// src/lib/fitWall.ts
//
// "Fit this wall" (§163): make up an exact length from catalogue widths,
// the way a designer would, so a run ends flush instead of leaving an
// odd gap. In order of preference:
//
//   1. catalogue widths that add up exactly;
//   2. catalogue widths plus a FILLER (a plain strip, up to the
//      business's fillerMaxMm, 100 mm unless changed);
//   3. catalogue widths plus ONE unit made to a custom width, kept
//      within the business's customWidthMinMm–customWidthMaxMm
//      (300–1,000 mm unless changed). Workshops here make any width; the
//      price follows, since a cabinet is priced from its real parts (§42).
//
// Within a step: fewest units (fewer, larger doors look calmer and cost
// less hardware), then the smallest filler or the custom width nearest a
// catalogue one. Code does this, not the
// agent: the model is poor at millimetre arithmetic (§155).
//
// The rules are the business's, set in Settings → Fitting a wall and in
// Getting started; DEFAULT_FIT_RULES until they save their own.

export interface FitRules {
  fillerMaxMm: number;
  customWidthMinMm: number;
  customWidthMaxMm: number;
}

export const DEFAULT_FIT_RULES: FitRules = { fillerMaxMm: 100, customWidthMinMm: 300, customWidthMaxMm: 1000 };

// Absent, partial or nonsense (from an old row, a hand edit) → defaults,
// field by field; a min above the max is swapped back into order.
export function normalizeFitRules(raw: unknown): FitRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof FitRules, unknown>>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : d);
  const fillerMaxMm = num(r.fillerMaxMm, DEFAULT_FIT_RULES.fillerMaxMm);
  const a = num(r.customWidthMinMm, DEFAULT_FIT_RULES.customWidthMinMm);
  const b = num(r.customWidthMaxMm, DEFAULT_FIT_RULES.customWidthMaxMm);
  return { fillerMaxMm, customWidthMinMm: Math.min(a, b), customWidthMaxMm: Math.max(a, b) };
}

export function fitRulesProblem(r: FitRules): string | null {
  if (r.fillerMaxMm > 300) return 'A filler wider than 300 mm is a gap, not a filler.';
  if (r.customWidthMinMm < 100) return 'The narrowest custom width must be at least 100 mm.';
  if (r.customWidthMaxMm > 1500) return 'The widest custom width can be at most 1,500 mm.';
  if (r.customWidthMinMm > r.customWidthMaxMm) return 'The narrowest custom width is wider than the widest.';
  return null;
}

export interface WallFit {
  // Widths left to right as placed (one may be custom).
  widthsMm: number[];
  // Index into widthsMm of the custom unit, and the catalogue width it is
  // made from (the nearest one).
  widened?: { index: number; fromMm: number };
  // A filler at the END of the run (the agent can move it), mm; 0 = none.
  fillerMm: number;
}

const MAX_UNITS = 12;

// Every way to reach each total with the fewest units, preferring wider
// units: best[s] = a sorted-descending list of widths summing to s.
function fewestUnits(widths: number[], limit: number): Map<number, number[]> {
  const ws = [...new Set(widths.filter((w) => w > 0))].sort((a, b) => b - a);
  const best = new Map<number, number[]>([[0, []]]);
  let frontier = [0];
  for (let n = 0; n < MAX_UNITS && frontier.length; n++) {
    const next: number[] = [];
    for (const s of frontier) {
      const combo = best.get(s)!;
      // Non-increasing order only, so each combination is built once.
      const cap = combo.length ? combo[combo.length - 1] : Infinity;
      for (const w of ws) {
        if (w > cap || s + w > limit || best.has(s + w)) continue;
        best.set(s + w, [...combo, w]);
        next.push(s + w);
      }
    }
    frontier = next;
  }
  return best;
}

export function fitWall(lengthMm: number, catalogueWidthsMm: number[], rules: FitRules = DEFAULT_FIT_RULES): WallFit | { problem: string } {
  const L = Math.round(lengthMm);
  if (L <= 0) return { problem: 'Nothing to fill: the length is 0 mm.' };
  if (L <= rules.fillerMaxMm) return { widthsMm: [], fillerMm: L };
  const best = fewestUnits(catalogueWidthsMm, L);

  // 1. Exact.
  const exact = best.get(L);
  if (exact) return { widthsMm: exact, fillerMm: 0 };

  // 2. With a filler: the fewest units, then the smallest filler.
  let withFiller: { combo: number[]; gap: number } | null = null;
  for (const [sum, combo] of best) {
    const gap = L - sum;
    if (!combo.length || gap < 1 || gap > rules.fillerMaxMm) continue;
    if (!withFiller || combo.length < withFiller.combo.length || (combo.length === withFiller.combo.length && gap < withFiller.gap)) withFiller = { combo, gap };
  }
  if (withFiller) return { widthsMm: withFiller.combo, fillerMm: withFiller.gap };

  // 3. One custom unit beside an exact run of catalogue widths (or alone):
  // the fewest units, then the custom width nearest a catalogue width.
  // It's made from that nearest catalogue unit, and goes at the end.
  const catalogue = [...new Set(catalogueWidthsMm.filter((w) => w > 0))];
  const nearest = (w: number) => catalogue.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), catalogue[0] ?? w);
  let widenedFit: WallFit | null = null;
  let off = Infinity;
  for (const [sum, combo] of best) {
    const w = L - sum;
    if (w < rules.customWidthMinMm || w > rules.customWidthMaxMm) continue;
    const from = nearest(w);
    const n = combo.length + 1;
    if (!widenedFit || n < widenedFit.widthsMm.length || (n === widenedFit.widthsMm.length && Math.abs(w - from) < off)) {
      widenedFit = { widthsMm: [...combo, w], widened: { index: combo.length, fromMm: from }, fillerMm: 0 };
      off = Math.abs(w - from);
    }
  }
  if (widenedFit) return widenedFit;
  return {
    problem: `Can't make up ${L} mm from the catalogue widths (${[...new Set(catalogueWidthsMm)].sort((a, b) => a - b).join(', ')}) with a filler up to ${rules.fillerMaxMm} mm or one unit widened to ${rules.customWidthMinMm}–${rules.customWidthMaxMm} mm.`,
  };
}
