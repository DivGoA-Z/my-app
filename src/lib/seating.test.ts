import { describe, expect, it } from 'vitest';
import { bestStool, checkSeatHeights, stoolsAlongIsland } from './seating';
import { calculateBOM } from './bom';
import { cabinet, layout, pricing } from '../test/fixtures';
import type { ApplianceCatalogItem } from '../types/Catalog';

const dims = { widthMm: 5000, depthMm: 4000 };
const stoolRow = (id: string, heightMm: number) =>
  ({ id, label: id, applianceType: 'stool', widthMm: 400, depthMm: 400, heightMm, defaultElevationMm: 0, unitPrice: 3500, createdAt: '', updatedAt: '' }) as ApplianceCatalogItem;
const catalog = [stoolRow('counter', 650), stoolRow('bar', 750)];
// A 1800 mm island (two 900 units), fronts south, a 300 mm seating overhang on the north.
const island = () =>
  ['i1', 'i2'].map((id, k) => cabinet('base-cabinet', 900, 600, 850, { id, x: 1800 + 900 * k, y: 1700, elevationMm: 0, slabOverhang: { back: 300 } }));
let n = 0;
const ids = () => `s${++n}`;

describe('stools at an island (§160)', () => {
  it('picks the stool whose seat suits the counter', () => {
    expect(bestStool(catalog, 890)?.id).toBe('counter');
    expect(bestStool(catalog, 1050)?.id).toBe('bar');
  });

  it('one stool per 600 mm along the seating side, tucked under the slab, facing the island', () => {
    const r = stoolsAlongIsland({ unit: island()[0], cabinets: island(), appliances: [], catalog, dims, layoutId: 'L', newId: ids });
    expect(r.placed).toHaveLength(2);
    // Carcass back at y 1700; stool near edge 50 mm off it → y 1250–1650.
    expect(r.placed.map((s) => [s.x + 200, s.y, s.rotationDeg])).toEqual([[2250, 1250, 0], [3150, 1250, 0]]);
    expect(stoolsAlongIsland({ unit: island()[0], cabinets: island(), appliances: r.placed, catalog, dims, layoutId: 'L', newId: ids }).placed).toEqual([]);
  });

  it('says why when there is no seating overhang or no stool in the catalogue', () => {
    const bare = island().map((c) => ({ ...c, slabOverhang: undefined }));
    expect(stoolsAlongIsland({ unit: bare[0], cabinets: bare, appliances: [], catalog, dims, layoutId: 'L' }).problem).toMatch(/no seating overhang/);
    expect(stoolsAlongIsland({ unit: island()[0], cabinets: island(), appliances: [], catalog: [], dims, layoutId: 'L' }).problem).toMatch(/No stool/);
  });

  it('flags a bar stool at a counter-height island', () => {
    const r = stoolsAlongIsland({ unit: island()[0], cabinets: island(), appliances: [], catalog: [stoolRow('bar', 750)], dims, layoutId: 'L', newId: ids });
    expect(checkSeatHeights(island(), r.placed)[0].message).toMatch(/is 140 mm below the 890 mm counter: about 300 mm/);
    const ok = stoolsAlongIsland({ unit: island()[0], cabinets: island(), appliances: [], catalog, dims, layoutId: 'L', newId: ids });
    expect(checkSeatHeights(island(), ok.placed)).toEqual([]);
  });

  it('on the quote only when the design says so', () => {
    const r = stoolsAlongIsland({ unit: island()[0], cabinets: island(), appliances: [], catalog, dims, layoutId: 'L', newId: ids });
    const total = (priceFurniture?: boolean) => calculateBOM([], r.placed, pricing({ layout: layout({ priceFurniture }) })).applianceSubtotal;
    expect(total(undefined)).toBe(0);
    expect(total(true)).toBe(7000);
  });
});
