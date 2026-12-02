import { describe, expect, it } from 'vitest';
import { checkIslands, islandGroups, seatingOverhangPatches } from './island';
import { overhangByWorldSide, slabAreaSqM, worldSideOf } from './countertop';
import { countertopAreaSqM } from './cabinetGeometry';
import { cabinet, layout } from '../test/fixtures';

const dims = { widthMm: 5000, depthMm: 4000, ceilingHeightMm: 2700 };
const room = layout({ dimensions: dims });
// A two-unit island in the middle, fronts facing south (rotation 0), backs to the north.
const island = () => [
  cabinet('base-cabinet', 900, 600, 850, { id: 'i1', x: 1800, y: 1700, elevationMm: 0 }),
  cabinet('drawer-unit', 900, 600, 850, { id: 'i2', x: 2700, y: 1700, elevationMm: 0 }),
];

describe('slab overhang per side (§159)', () => {
  it("maps a unit's own sides to the room's directions", () => {
    expect(worldSideOf(0, 'back')).toBe('minY');
    expect(worldSideOf(90, 'front')).toBe('minX');
    expect(worldSideOf(180, 'left')).toBe('maxX');
    expect(worldSideOf(270, 'right')).toBe('minY');
  });

  it('20 mm a side unless set; area follows (unchanged when nothing is set)', () => {
    const c = cabinet('base-cabinet', 600, 600, 850, { x: 0, y: 0, elevationMm: 0 });
    expect(slabAreaSqM(c)).toBeCloseTo(0.64 * 0.64, 9);
    const seat = { ...c, slabOverhang: { back: 300 } };
    expect(overhangByWorldSide(seat)).toEqual({ minX: 20, maxX: 20, minY: 300, maxY: 20 });
    expect(countertopAreaSqM([seat])).toBeCloseTo(0.64 * 0.92, 9);
  });
});

describe('islands (§159)', () => {
  it('groups touching free-standing units; wall units are not islands', () => {
    const wallUnit = cabinet('base-cabinet', 600, 600, 850, { id: 'w', x: 0, y: 0, elevationMm: 0 });
    expect(islandGroups([...island(), wallUnit], dims).map((g) => g.map((c) => c.id))).toEqual([['i1', 'i2']]);
  });

  it('the seating preset puts 300 mm on every free back of the island', () => {
    expect(seatingOverhangPatches(island()[0], island(), dims)).toEqual([
      { id: 'i1', slabOverhang: { back: 300 } },
      { id: 'i2', slabOverhang: { back: 300 } },
    ]);
  });

  it('flags a bare back and a tight walkway, and neither once it has seating and room', () => {
    const tight = [...island(), cabinet('base-cabinet', 600, 600, 850, { id: 'n', x: 2000, y: 0, elevationMm: 0 })];
    // North run 0–600; island slab from 1680 → 1080 mm: fine. Make it tight by moving the island up.
    const close = tight.map((c) => (c.id.startsWith('i') ? { ...c, y: 1300 } : c));
    const msgs = checkIslands(room, close, []).map((f) => f.message);
    expect(msgs.some((m) => /back shows on 2 units/.test(m))).toBe(true);
    expect(msgs.some((m) => /only 680 mm to walk on its north side/.test(m))).toBe(true);
    const seated = island().map((c) => ({ ...c, slabOverhang: { back: 300 } }));
    expect(checkIslands(room, seated, [])).toEqual([]);
  });
});
