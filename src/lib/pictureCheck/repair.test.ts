// The repairs' pure parts (§178, spec Step 8): masks, paste-back, seams,
// restoring an area, and the words.
import { describe, expect, it } from 'vitest';
import { dilate, faultMask, isEmpty, pasteBack, patchText, redoText, relightText, repairFits, restore, seamDifference, type ItemIds, type Rgba } from './repair';
import type { Fault } from './decide';
import type { Checklist } from './checklist';

const W = 60;
const H = 40;
const solid = (v: number): Rgba => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(v) });
const noise = (seed: number): Rgba => {
  const d = new Uint8ClampedArray(W * H * 4);
  let s = seed;
  for (let i = 0; i < d.length; i++) d[i] = (s = (s * 1103515245 + 12345) & 0x7fffffff) % 256;
  return { width: W, height: H, data: d };
};
const rect = (x0: number, y0: number, x1: number, y1: number) => {
  const m = new Uint8Array(W * H);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 1;
  return m;
};
const fault = (over: Partial<Fault>): Fault => ({ key: 'k', severity: 'must', category: 'extra', words: 'There’s an extra object: vase.', itemIds: [], boxes: [], mask: 'box', grow: 0, rank: 1, ...over });

describe('masks', () => {
  it('dilate grows a square by r each way', () => {
    const m = dilate(rect(20, 20, 22, 22), W, H, 3);
    expect(m.reduce((s, v) => s + v, 0)).toBe(8 * 8);
    expect(m[17 * W + 17]).toBe(1);
    expect(m[16 * W + 17]).toBe(0);
  });
  it('a box fault: its box, grown by its share of the width', () => {
    const m = faultMask(fault({ boxes: [[250, 500, 500, 600]], grow: 0.05 }), W, H, null); // x 30–36, y 10–20, grown 3
    expect(m[10 * W + 30]).toBe(1);
    expect(m[7 * W + 27]).toBe(1);
    expect(m[6 * W + 30]).toBe(0);
  });
  it('an item fault: the item’s pixels in the item map, scaled to the picture', () => {
    // A 30 × 20 map; item 7 fills its left half.
    const ids = new Uint32Array(30 * 20);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 15; x++) ids[y * 30 + x] = 7;
    const items: ItemIds = { width: 30, height: 20, ids, tagIndex: new Map([['appliance:hob', 7]]) };
    const m = faultMask(fault({ itemIds: ['appliance:hob'], mask: 'item', category: 'missing' }), W, H, items);
    expect(m[0]).toBe(1);
    expect(m[W - 1]).toBe(0);
    expect(m.reduce((s, v) => s + v, 0)).toBe((W / 2) * H);
  });
  it('nothing to place: no area', () => {
    expect(isEmpty(faultMask(fault({ boxes: [] }), W, H, null))).toBe(true);
  });
});

describe('paste-back', () => {
  it('pixels outside the mask are identical to the picture being improved', () => {
    const base = noise(1);
    const repair = noise(2);
    const mask = rect(10, 10, 40, 30);
    const out = pasteBack(base, repair, mask);
    for (let p = 0; p < W * H; p++) {
      if (mask[p]) continue;
      for (let c = 0; c < 4; c++) expect(out.data[p * 4 + c]).toBe(base.data[p * 4 + c]);
    }
  });
  it('the repair inside, blended over the edge', () => {
    const out = pasteBack(solid(0), solid(240), rect(0, 0, 60, 40));
    expect(out.data[(20 * W + 30) * 4]).toBe(240); // far from any edge… the picture's edge isn't a seam
    const part = pasteBack(solid(0), solid(240), rect(10, 5, 50, 35));
    expect(part.data[(20 * W + 30) * 4]).toBe(240);
    const edge = part.data[(20 * W + 10) * 4];
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(240);
  });
  it('a repair of another size is refused', () => {
    expect(() => pasteBack(solid(0), { width: 30, height: 20, data: new Uint8ClampedArray(30 * 20 * 4) }, rect(0, 0, 1, 1))).toThrow();
  });
});

describe('seams and restoring', () => {
  it('an area whose surroundings changed a lot has a visible seam', () => {
    const area = rect(20, 10, 40, 30);
    expect(seamDifference(solid(100), solid(100), area)).toBe(0);
    expect(seamDifference(solid(100), solid(130), area)).toBeGreaterThan(10);
    expect(seamDifference(solid(100), solid(105), area)).toBeLessThan(10);
  });
  it('a restored area is identical to the picture before the patch', () => {
    const before = noise(3);
    const patched = pasteBack(before, noise(4), rect(5, 5, 55, 35));
    const area = rect(5, 5, 30, 35);
    const out = restore(patched, before, area);
    for (let p = 0; p < W * H; p++) if (area[p]) for (let c = 0; c < 4; c++) expect(out.data[p * 4 + c]).toBe(before.data[p * 4 + c]);
    // …and the other area keeps its repair.
    expect(out.data[(20 * W + 45) * 4]).toBe(patched.data[(20 * W + 45) * 4]);
  });
  it('a repair of the same shape is resized; another shape is discarded', () => {
    expect(repairFits({ width: 1376, height: 768 }, { width: 1376, height: 768 })).toBe('same');
    expect(repairFits({ width: 1376, height: 768 }, { width: 2752, height: 1536 })).toBe('resize');
    expect(repairFits({ width: 1376, height: 768 }, { width: 1024, height: 1024 })).toBe('discard');
  });
});

describe('the words', () => {
  const checklist = {
    looks: [{ id: 'appliance-ch', words: 'Chimney: slim stainless-steel chimney hood', itemIds: ['appliance:ch'], severity: 'must' }],
    runs: [{ wall: 'north wall, lower units', itemIds: ['cabinet:c1'], words: 'sink base unit, drawer unit' }],
    pairs: [{ upperId: 'appliance:ch', lowerId: 'appliance:hob' }],
  } as unknown as Checklist;
  const describe1 = (t: string) => ({ 'appliance:ch': 'chimney', 'appliance:hob': 'hob' })[t] ?? t;
  it('a patch: the spec’s opening, then one numbered line per fault', () => {
    const text = patchText(
      [
        fault({ category: 'missing', itemIds: ['appliance:ch'] }),
        fault({ category: 'extra', words: 'There’s an extra object: potted plant.' }),
        fault({ category: 'fit', itemIds: ['appliance:ch'] }),
        fault({ category: 'run', itemIds: ['cabinet:c1'] }),
      ],
      checklist,
      describe1
    );
    expect(text.split('\n')).toEqual([
      'Change only the white areas of the mask. Keep the camera, light, shadows and everything else exactly the same.',
      '1. Add the chimney here: Chimney: slim stainless-steel chimney hood.',
      '2. Remove the potted plant. Show the plain surface behind it, as in the layout image.',
      '3. The chimney must be exactly where it is in the layout image: same width, same height, lined up with the hob.',
      '4. Make these units exactly as in the layout image, left to right: sink base unit, drawer unit.',
    ]);
  });
  it('a relight names the plan, the fixes, and what it spoiled last time', () => {
    const t = relightText('Daylight through the window in view.', ['flat_light'], [fault({ words: 'The window is in a different place from the design.' })]);
    expect(t).toContain('Change only the light, shadows and surface realism');
    expect(t).toContain('Soft shadows fall under the wall units');
    expect(t).toContain('Last time: The window is in a different place from the design. Keep it exactly as it is.');
  });
  it('a redo says why the earlier one was rejected', () => {
    expect(redoText([fault({ words: 'The sink is missing.' })])).toBe('An earlier attempt was rejected for these reasons. Avoid them:\n- The sink is missing.');
  });
});
