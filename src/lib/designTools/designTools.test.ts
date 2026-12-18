import { describe, expect, it } from 'vitest';
import { fillRun, type DesignContext } from './fillRun';
import { listCatalogue } from './listCatalogue';
import { createRoom } from './createRoom';
import { placeAppliance } from './placeAppliance';
import { priceDesign, runChecks } from './review';
import { fitRun } from './fitRun';
import { describeDesign } from './describeDesign';
import { currentFootprintRect } from '../footprint';
import { layout, pricing } from '../../test/fixtures';
import type { ApplianceCatalogItem, CatalogItem } from '../../types/Catalog';
import type { RoomLayout } from '../../types/layout';

const cat = (id: string, moduleType: CatalogItem['moduleType'], widthMm: number, depthMm: number, heightMm: number, unitPrice = 0) =>
  ({ id, label: id, category: 'Base', moduleType, widthMm, depthMm, heightMm, material: 'HDMR', finishId: 'f', unitPrice, createdAt: '', updatedAt: '' }) as CatalogItem;
const app = (id: string, applianceType: ApplianceCatalogItem['applianceType'], widthMm: number, depthMm: number, heightMm: number, defaultElevationMm: number, unitPrice = 1000) =>
  ({ id, label: id, applianceType, widthMm, depthMm, heightMm, defaultElevationMm, unitPrice, createdAt: '', updatedAt: '' }) as ApplianceCatalogItem;

const catalog = [cat('base600', 'base-cabinet', 600, 600, 850), cat('base450', 'base-cabinet', 450, 600, 850), cat('wall600', 'wall-cabinet', 600, 300, 700)];
const applianceCatalog = [
  app('hob', 'stove', 600, 550, 100, 850, 32000),
  app('chimney', 'chimney', 600, 400, 500, 1650, 21000),
  app('fridge', 'fridge', 700, 700, 1800, 0),
  app('stool', 'stool', 400, 400, 650, 0),
];
const room = (extra: Partial<RoomLayout> = {}) => layout({ id: 'L', dimensions: { widthMm: 3000, depthMm: 2400, ceilingHeightMm: 2700 }, ...extra });
const ctx = (extra: Partial<DesignContext> = {}): DesignContext => ({ layout: room(), cabinets: [], appliances: [], obstacles: [], catalog, applianceCatalog, ...extra });
let n = 0;
const id = () => `i${++n}`;
const rect = (c: Parameters<typeof currentFootprintRect>[0]) => {
  const r = currentFootprintRect(c);
  return [r.x, r.y, r.widthMm, r.depthMm];
};

describe('list_catalogue (§161)', () => {
  it('lists cabinets and appliances as short rows, narrowed by kind or type', () => {
    const all = listCatalogue(ctx());
    expect(all.cabinets.map((c) => c.id)).toEqual(['base450', 'base600', 'wall600']);
    expect(all.appliances.find((a) => a.id === 'chimney')).toMatchObject({ type: 'chimney', elevationMm: 1650, priceRupees: 21000 });
    expect(listCatalogue(ctx(), { kind: 'cabinets' }).appliances).toEqual([]);
    expect(listCatalogue(ctx(), { type: 'wall-cabinet' }).cabinets.map((c) => c.id)).toEqual(['wall600']);
  });
});

describe('create_room (§161)', () => {
  it('makes four walls, open sides marked, openings measured from the left as you face the wall', () => {
    const r = createRoom(
      {
        widthMm: 3000,
        depthMm: 2400,
        openSides: ['south'],
        openings: [
          { wall: 'north', kind: 'window', fromLeftMm: 900 },
          { wall: 'west', kind: 'door', fromLeftMm: 300 },
        ],
      },
      id
    );
    expect(r.problems).toEqual([]);
    const walls = r.room!.walls;
    expect(walls.map((w) => [w.orientation, w.lengthMm, !!w.open])).toEqual([['north', 3000, false], ['east', 2400, false], ['south', 3000, true], ['west', 2400, false]]);
    expect(walls[0].openings![0]).toMatchObject({ kind: 'window', offsetMm: 900, widthMm: 1200, sillMm: 900 });
    // West counts from its left (the south end): 2400 − 300 − 900.
    expect(walls[3].openings![0]).toMatchObject({ kind: 'door', offsetMm: 1200, widthMm: 900, sillMm: 0 });
    expect(r.room!.dimensions.ceilingHeightMm).toBe(2700);
  });

  it('refuses what cannot be built, saying which opening and why', () => {
    expect(createRoom({ widthMm: 0, depthMm: 2400 }).problems[0]).toMatch(/more than 0/);
    const r = createRoom({
      widthMm: 3000,
      depthMm: 2400,
      openSides: ['east'],
      openings: [
        { wall: 'north', kind: 'window', fromLeftMm: 2500 },
        { wall: 'east', kind: 'door', fromLeftMm: 0 },
      ],
    });
    expect(r.room).toBeUndefined();
    expect(r.problems).toEqual([expect.stringMatching(/runs off the 3000 mm wall/), expect.stringMatching(/east side is open/)]);
    expect(createRoom({ widthMm: 3000, depthMm: 2400, openings: [{ wall: 'north', kind: 'window', fromLeftMm: 0 }, { wall: 'north', kind: 'window', fromLeftMm: 600 }] }).problems[0]).toMatch(/overlaps another opening/);
  });
});

describe('place_appliance (§161)', () => {
  const run = () => fillRun(ctx(), { wall: 'north', fromLeftMm: 0, modules: ['base600', 'base600'] }, id).placed;

  it('against a wall, turned to face the room', () => {
    const r = placeAppliance(ctx(), { catalogItemId: 'fridge', wall: 'east', fromLeftMm: 0 }, id);
    expect(rect(r.placed!)).toEqual([2300, 0, 700, 700]);
    expect(r.placed).toMatchObject({ rotationDeg: 90, elevationMm: 0, catalogItemId: 'fridge', unitPrice: 1000 });
  });

  it('a hob centred on its base unit; a chimney over the hob, backed onto the wall', () => {
    const cabinets = run();
    const hob = placeAppliance(ctx({ cabinets }), { catalogItemId: 'hob', centredOn: cabinets[1].id }, id).placed!;
    expect(rect(hob)).toEqual([600, 25, 600, 550]);
    expect(hob.elevationMm).toBe(850);
    const chimney = placeAppliance(ctx({ cabinets, appliances: [hob] }), { catalogItemId: 'chimney', centredOn: hob.id }, id).placed!;
    expect(rect(chimney)).toEqual([600, 0, 600, 400]);
    expect(chimney.elevationMm).toBe(1650);
  });

  it('on a south-wall unit the chimney backs onto the south wall', () => {
    const cabinets = fillRun(ctx(), { wall: 'south', fromLeftMm: 0, modules: ['base600'] }, id).placed;
    const hob = placeAppliance(ctx({ cabinets }), { catalogItemId: 'hob', centredOn: cabinets[0].id }, id).placed!;
    const chimney = placeAppliance(ctx({ cabinets, appliances: [hob] }), { catalogItemId: 'chimney', centredOn: hob.id }, id).placed!;
    expect(rect(chimney)).toEqual([2400, 2000, 600, 400]);
    expect(chimney.rotationDeg).toBe(180);
  });

  it('refuses unknown ids, outside the room, and a clash; never with its own host', () => {
    expect(placeAppliance(ctx(), { catalogItemId: 'nope', wall: 'north', fromLeftMm: 0 }).problem).toMatch(/list_catalogue/);
    expect(placeAppliance(ctx(), { catalogItemId: 'fridge', wall: 'north', fromLeftMm: 2500 }).problem).toMatch(/outside the room/);
    const cabinets = run();
    expect(placeAppliance(ctx({ cabinets }), { catalogItemId: 'fridge', wall: 'north', fromLeftMm: 900 }).problem).toMatch(/clashes with a base-cabinet/);
    // Set into its host at the host's height: no clash reported.
    expect(placeAppliance(ctx({ cabinets }), { catalogItemId: 'hob', centredOn: cabinets[0].id, elevationMm: 800 }, id).placed).toBeDefined();
  });
});

describe('run_checks and price (§161)', () => {
  it('reports clashes by name and the editor’s layout findings', () => {
    const [a] = fillRun(ctx(), { wall: 'north', fromLeftMm: 0, modules: ['base600'] }, id).placed;
    const b = { ...a, id: 'dup', x: a.x + 300 };
    const findings = runChecks({ layout: room(), cabinets: [a, b], appliances: [] });
    expect(findings[0]).toMatchObject({ kind: 'clash', message: expect.stringMatching(/base-cabinet 600 mm .* overlaps base-cabinet 600 mm \(dup\)/) });
    expect(runChecks({ layout: room(), cabinets: [a], appliances: [] }).filter((f) => f.kind === 'clash')).toEqual([]);
  });

  it('prices through calculateBOM: appliances at catalogue price, stools free unless charged', () => {
    const c = ctx();
    const fridge = placeAppliance(c, { catalogItemId: 'fridge', wall: 'east', fromLeftMm: 0 }, id).placed!;
    const stool = placeAppliance(c, { catalogItemId: 'stool', wall: 'south', fromLeftMm: 0 }, id).placed!;
    const p = priceDesign([], [fridge, stool], pricing({ layout: room() }));
    expect(p.appliances).toBe(1000);
    expect(p.grandTotal).toBeGreaterThanOrEqual(1000);
    expect(p.note).toMatch(/not a quote/);
    expect(priceDesign([], [fridge, stool], pricing({ layout: room({ priceFurniture: true }) })).appliances).toBe(2000);
  });
});

describe('fit_run (§163)', () => {
  const drawers = [cat('dr600', 'drawer-unit', 600, 600, 850), cat('dr900', 'drawer-unit', 900, 600, 850)];
  const c = () => ctx({ catalog: [...catalog, ...drawers] });

  it('fills a stretch exactly from the chosen units', () => {
    const r = fitRun(c(), { wall: 'north', fromLeftMm: 0, lengthMm: 1500, choices: ['dr600', 'dr900'] }, undefined, id);
    expect(r.problem).toBeUndefined();
    expect(r.placed.map((p) => p.widthMm)).toEqual([900, 600]);
    expect(r.filler).toBeUndefined();
  });

  it('leaves a filler at the end, returned as a loose part', () => {
    const r = fitRun(c(), { wall: 'north', fromLeftMm: 0, lengthMm: 1560, choices: ['dr600', 'dr900'] }, undefined, id);
    expect(r.placed.map((p) => p.widthMm)).toEqual([900, 600]);
    expect(r.filler).toMatchObject({ fromLeftMm: 1500, widthMm: 60, part: { lengthMm: 850, widthMm: 60, quantity: 1 } });
  });

  it('makes one unit to a custom width within the business limits, and says so', () => {
    const r = fitRun(c(), { wall: 'north', fromLeftMm: 0, lengthMm: 1350, choices: ['dr600'] }, undefined, id);
    expect(r.placed.map((p) => [p.widthMm, p.depthMm, p.heightMm])).toEqual([[600, 600, 850], [750, 600, 850]]);
    expect(r.custom).toMatchObject({ cabinetId: r.placed[1].id, catalogueWidthMm: 600, widthMm: 750 });
    // A tighter limit: nothing over 700 is made, so it can't fit.
    expect(fitRun(c(), { wall: 'north', fromLeftMm: 0, lengthMm: 1350, choices: ['dr600'] }, { fillerMaxMm: 100, customWidthMinMm: 300, customWidthMaxMm: 700 }).problem).toMatch(/Can't make up 1350/);
  });

  it('refuses a mix of levels, and passes on fill_run’s reasons', () => {
    expect(fitRun(c(), { wall: 'north', fromLeftMm: 0, lengthMm: 1200, choices: ['dr600', 'wall600'] }).problem).toMatch(/one level/);
    expect(fitRun(c(), { wall: 'north', fromLeftMm: 2700, lengthMm: 600, choices: ['dr600'] }).problem).toMatch(/past the end/);
  });
});

describe('run_checks: standard sizes (§163)', () => {
  it('flags a cabinet off the business standard', () => {
    const odd = fillRun(ctx({ catalog: [cat('b720', 'base-cabinet', 600, 560, 720)] }), { wall: 'north', fromLeftMm: 0, modules: ['b720'] }, id).placed;
    const std = { base: { depthMm: 600, heightMm: 850 }, wall: { depthMm: 300, heightMm: 700 }, tall: { depthMm: 600, heightMm: 2100 } };
    const f = runChecks({ layout: room(), cabinets: odd, appliances: [], standard: std }).filter((x) => x.kind === 'size');
    expect(f[0].message).toMatch(/depth 560 \(standard 600\), height 720 \(standard 850\)/);
    expect(runChecks({ layout: room(), cabinets: odd, appliances: [] }).filter((x) => x.kind === 'size')).toEqual([]);
  });
});

describe('describe_design (§164)', () => {
  it('free stretches per wall and level, counting a corner unit, a pillar, a door and a window', () => {
    const corner = cat('cn900', 'corner-blind', 900, 900, 850);
    const c = ctx({ catalog: [...catalog, corner] });
    const north = fillRun(c, { wall: 'north', fromLeftMm: 0, modules: ['cn900', 'base600'] }, id).placed;
    const walls = createRoom({ widthMm: 3000, depthMm: 2400, openings: [{ wall: 'north', kind: 'window', fromLeftMm: 1800, widthMm: 900 }, { wall: 'south', kind: 'door', fromLeftMm: 0 }] }).room!.walls;
    const pillar = { id: 'p1', type: 'pillar', x: 2700, y: 0, widthMm: 300, depthMm: 300, heightMm: 2700, elevationMm: 0, rotationDeg: 0 } as DesignContext['obstacles'][number];
    const d = describeDesign(ctx({ layout: room({ walls }), cabinets: north, obstacles: [pillar] }));
    const n = d.walls.find((w) => w.wall === 'north')!;
    // Base: corner 0–900, base 900–1500, pillar 2700–3000; the window's sill is above the counter.
    expect(n.base.free).toEqual([[1500, 2700]]);
    // Wall level: the window (1800–2700) reaches the wall-unit band; the pillar too.
    expect(n.wallLevel.free).toEqual([[0, 1800]]);
    // The corner unit is 900 deep, so it also takes the start of the WEST wall's base strip (from its left = the south end).
    const west = d.walls.find((w) => w.wall === 'west')!;
    expect(west.base.free).toEqual([[0, 1500]]);
    // South: the door (900 from its left corner) blocks both levels.
    expect(d.walls.find((w) => w.wall === 'south')!.base.free).toEqual([[900, 3000]]);
  });
});
