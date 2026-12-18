import { describe, expect, it } from 'vitest';
import { DEFAULT_FIT_RULES, fitRulesProblem, fitWall, normalizeFitRules } from './fitWall';

const LADDER = [300, 400, 450, 500, 600, 800, 900, 1000, 1200];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('fitWall (§163)', () => {
  it('exact from catalogue widths, fewest and widest units first', () => {
    expect(fitWall(2400, LADDER)).toEqual({ widthsMm: [1200, 1200], fillerMm: 0 });
    // No two ladder widths make 1850; three do.
    const r = fitWall(1850, LADDER);
    expect('problem' in r ? null : [sum(r.widthsMm), r.widthsMm.length, r.fillerMm]).toEqual([1850, 3, 0]);
  });

  it('a filler when catalogue widths fall short by no more than the limit', () => {
    // Two units and 70 mm beats three units and 20 mm (1200 + 800 + 450).
    expect(fitWall(2470, LADDER)).toEqual({ widthsMm: [1200, 1200], fillerMm: 70 });
    expect(fitWall(60, LADDER)).toEqual({ widthsMm: [], fillerMm: 60 });
  });

  it('otherwise one unit widened, within the custom limits', () => {
    // 1200 leaves 150, past a 100 mm filler; 600 + a 750 custom unit fits.
    const r = fitWall(1350, [600, 1200]);
    expect(r).toEqual({ widthsMm: [600, 750], widened: { index: 1, fromMm: 600 }, fillerMm: 0 });
    // The business's own limits: a 200 mm filler is now allowed.
    expect(fitWall(1350, [600, 1200], { ...DEFAULT_FIT_RULES, fillerMaxMm: 200 })).toEqual({ widthsMm: [1200], fillerMm: 150 });
  });

  it('says why when nothing fits', () => {
    const r = fitWall(250, [600], DEFAULT_FIT_RULES);
    expect('problem' in r && r.problem).toMatch(/Can't make up 250 mm/);
  });

  it('a short stretch with nothing to widen is one custom unit', () => {
    expect(fitWall(350, [600])).toEqual({ widthsMm: [350], widened: { index: 0, fromMm: 600 }, fillerMm: 0 });
  });

  it('reads stored rules safely and checks them', () => {
    expect(normalizeFitRules(null)).toEqual(DEFAULT_FIT_RULES);
    expect(normalizeFitRules({ fillerMaxMm: 75, customWidthMinMm: 900, customWidthMaxMm: 400 })).toEqual({ fillerMaxMm: 75, customWidthMinMm: 400, customWidthMaxMm: 900 });
    expect(fitRulesProblem(DEFAULT_FIT_RULES)).toBeNull();
    expect(fitRulesProblem({ ...DEFAULT_FIT_RULES, fillerMaxMm: 400 })).toMatch(/gap, not a filler/);
  });
});
