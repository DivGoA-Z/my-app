import { describe, expect, it } from 'vitest';
import { fillRun, type DesignContext } from './fillRun';
import { currentFootprintRect } from '../footprint';
import { cabinet, layout } from '../../test/fixtures';
import type { CatalogItem } from '../../types/Catalog';
import type { Wall } from '../../types/layout';

const cat = (id: string, moduleType: CatalogItem['moduleType'], widthMm: number, depthMm: number, heightMm: number) =>
  ({ id, label: id, category: 'Base', moduleType, widthMm, depthMm, heightMm, material: 'HDMR', finishId: 'f', unitPrice: 0, createdAt: '', updatedAt: '' }) as CatalogItem;
const catalog = [cat('base600', 'base-cabinet', 600, 600, 850), cat('sink900', 'sink-unit', 900, 600, 850), cat('wall600', 'wall-cabinet', 600, 300, 700)];
const ctx = (extra: Partial<DesignContext> = {}, walls: Wall[] = []): DesignContext => ({
  layout: layout({ id: 'L', dimensions: { widthMm: 3000, depthMm: 2400, ceilingHeightMm: 2700 }, walls }),
  cabinets: [],
  appliances: [],
  obstacles: [],
  catalog,
  ...extra,
});
let n = 0;
const id = () => `c${++n}`;
const rect = (c: Parameters<typeof currentFootprintRect>[0]) => {
  const r = currentFootprintRect(c);
  return [r.x, r.y, r.widthMm, r.depthMm];
};

describe('fill_run (§155)', () => {
  it('lays modules left to right on the north wall, fronts facing the room', () => {
    const r = fillRun(ctx(), { wall: 'north', fromLeftMm: 0, modules: ['base600', 'sink900', 'base600'] }, id);
    expect(r.stoppedAt).toBeUndefined();
    expect(r.placed.map(rect)).toEqual([[0, 0, 600, 600], [600, 0, 900, 600], [1500, 0, 600, 600]]);
    expect(r.placed.every((c) => c.rotationDeg === 0)).toBe(true);
    expect(r.endFromLeftMm).toBe(2100);
  });

  it('on the east wall, left as you face it is the north end; the units turn to face west', () => {
    const r = fillRun(ctx(), { wall: 'east', fromLeftMm: 600, modules: ['base600'] }, id);
    expect(r.placed.map(rect)).toEqual([[2400, 600, 600, 600]]);
    expect(r.placed[0].rotationDeg).toBe(90);
  });

  it('south and west walls count from their own left corner', () => {
    expect(fillRun(ctx(), { wall: 'south', fromLeftMm: 0, modules: ['base600'] }, id).placed.map(rect)).toEqual([[2400, 1800, 600, 600]]);
    expect(fillRun(ctx(), { wall: 'west', fromLeftMm: 0, modules: ['base600'] }, id).placed.map(rect)).toEqual([[0, 1800, 600, 600]]);
  });

  it('wall units hang at the chosen bottom height', () => {
    const r = fillRun(ctx(), { wall: 'north', fromLeftMm: 0, modules: ['wall600'], bottomMm: 1500 }, id);
    expect([r.placed[0].elevationMm, r.placed[0].depthMm]).toEqual([1500, 300]);
  });

  it('stops, placing nothing more, past the end of the wall, on a clash, or over a window', () => {
    const over = fillRun(ctx(), { wall: 'north', fromLeftMm: 2700, modules: ['base600'] }, id);
    expect(over.placed).toEqual([]);
    expect(over.stoppedAt?.reason).toMatch(/past the end of the north wall \(3000 mm\)/);

    const taken = ctx({ cabinets: [cabinet('base-cabinet', 600, 600, 850, { x: 600, y: 0, elevationMm: 0 })] });
    const clash = fillRun(taken, { wall: 'north', fromLeftMm: 0, modules: ['base600', 'base600'] }, id);
    expect(clash.placed).toHaveLength(1);
    expect(clash.stoppedAt).toMatchObject({ index: 1, reason: expect.stringMatching(/clashes with a base-cabinet/) });

    const window: Wall = { id: 'n', orientation: 'north', lengthMm: 3000, openings: [{ id: 'w', wallId: 'north', kind: 'window', offsetMm: 0, widthMm: 900, heightMm: 1000, sillMm: 1100, suppliedByUs: false }] };
    expect(fillRun(ctx({}, [window]), { wall: 'north', fromLeftMm: 0, modules: ['wall600'], bottomMm: 1500 }, id).stoppedAt?.reason).toMatch(/cover the window/);
    expect(fillRun(ctx(), { wall: 'north', fromLeftMm: 0, modules: ['nope'] }, id).stoppedAt?.reason).toMatch(/list_catalogue/);
  });
});
