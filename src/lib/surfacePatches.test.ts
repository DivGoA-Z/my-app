import { describe, expect, it } from 'vitest';
import { coveredAreaMm2, patchVisibleSqM } from './surfacePatches';
import { calculateBOM } from './bom';
import { cabinet, layout, pricing } from '../test/fixtures';
import type { SurfacePatch, Wall, WallOrientation } from '../types/layout';

const walls = (finishId?: string, open: WallOrientation[] = []): Wall[] =>
  (['north', 'east', 'south', 'west'] as WallOrientation[]).map((o) => ({
    id: o,
    orientation: o,
    lengthMm: 3000,
    finishId,
    open: open.includes(o) || undefined,
    openings: o === 'north' ? [{ id: 'win', wallId: 'north', kind: 'window', offsetMm: 2000, widthMm: 1000, heightMm: 1000, sillMm: 1000, suppliedByUs: false }] : [],
  }));
const room = (patches: SurfacePatch[], open: WallOrientation[] = []) =>
  layout({ dimensions: { widthMm: 3000, depthMm: 3000, ceilingHeightMm: 2700 }, walls: walls('paint', open), surfacePatches: patches });
// A backsplash band on the north wall, 0–3000 along, 900–1500 up.
const band: SurfacePatch = { id: 'p1', surface: 'north', xMm: 0, yMm: 900, widthMm: 3000, heightMm: 600, finishId: 'tile', label: 'Backsplash' };
const finishes = [
  { id: 'paint', label: 'Paint', pricePerSqM: 100, patternCategory: 'solid' },
  { id: 'tile', label: 'Subway tile', pricePerSqM: 2000, patternCategory: 'solid' },
] as never;

describe('patches of another finish (§158)', () => {
  it('counts overlapping blockers once', () => {
    expect(coveredAreaMm2({ x0: 0, y0: 0, x1: 10, y1: 10 }, [{ x0: 0, y0: 0, x1: 5, y1: 10 }, { x0: 3, y0: 0, x1: 8, y1: 10 }])).toBe(80);
  });

  it('charges only what can be seen: minus the window and the wall units in front', () => {
    // Window 2000–3000 × 1000–2000 overlaps the band by 1000 × 500.
    expect(patchVisibleSqM(band, room([band]), [], [])).toBeCloseTo(1.8 - 0.5, 6);
    const upper = cabinet('wall-cabinet', 1000, 300, 700, { x: 0, y: 0, elevationMm: 1400 }); // covers 0–1000 × 1400–1500
    expect(patchVisibleSqM(band, room([band]), [upper], [])).toBeCloseTo(1.3 - 0.1, 6);
  });

  it('a patch on an open side does not exist', () => {
    expect(patchVisibleSqM(band, room([band], ['north']), [], [])).toBe(0);
  });

  it('on the quote: its own line at its own rate, and taken off the wall paint', () => {
    const bom = (patches: SurfacePatch[]) => calculateBOM([], [], { ...pricing({ layout: room(patches) }), finishes });
    const without = bom([]);
    const withBand = bom([band]);
    const north = (b: typeof without) => b.surfaceLineItems.find((l) => l.surface === 'North wall')!;
    const patchLine = withBand.surfaceLineItems.find((l) => l.surface === 'North wall · Backsplash')!;
    expect(patchLine.exposedSqM).toBeCloseTo(1.3, 6);
    expect(patchLine.lineTotal).toBeCloseTo(2600, 6);
    expect(north(without).exposedSqM - north(withBand).exposedSqM).toBeCloseTo(1.3, 6);
  });
});

describe('editing patches (§158)', () => {
  it('"from the left as you face it" maps to the wall start on every wall', async () => {
    const { wallXFromLeft } = await import('./surfacePatches');
    const dims = { widthMm: 4000, depthMm: 3000 };
    expect(wallXFromLeft('north', 500, 1000, dims)).toBe(500);
    expect(wallXFromLeft('east', 500, 1000, dims)).toBe(500);
    expect(wallXFromLeft('south', 500, 1000, dims)).toBe(2500);
    expect(wallXFromLeft('west', 500, 1000, dims)).toBe(1500);
  });

  it('the Backsplash preset fills from the counter to the lowest wall cabinet', async () => {
    const { backsplashPreset } = await import('./surfacePatches');
    const l = room([]);
    expect(backsplashPreset('north', l, [cabinet('wall-cabinet', 600, 300, 700, { x: 0, y: 0, elevationMm: 1450 })])).toEqual({ fromLeftMm: 0, yMm: 890, widthMm: 3000, heightMm: 560 });
    expect(backsplashPreset('north', l, []).heightMm).toBe(610);
  });
});
