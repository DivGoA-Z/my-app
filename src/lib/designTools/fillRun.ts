// src/lib/designTools/fillRun.ts
//
// The design agent's main tool (§155): lay a run of catalogue cabinets
// along one wall, left to right as you stand facing it, starting at
// `fromLeftMm`. CODE does the geometry (which corner, which rotation,
// stored x/y); the agent only says which modules, in which order.
// Language models are poor at millimetre arithmetic, so it never has to
// compute a coordinate.
//
// Each module is checked before it's placed: past the end of the wall,
// a clash with anything already there (cabinets, appliances, pillars,
// and the modules placed earlier in this run), or a wall unit covering a
// window. A module that fails is NOT placed; the run stops there and the
// result says why and where, so the agent can fix its plan and call
// again. Nothing here saves: the caller adds `placed` to the design.

import type { ApplianceCatalogItem, CatalogItem } from '../../types/Catalog';
import type { PlacedCabinetItem } from '../../types/cabinet';
import type { PlacedApplianceItem } from '../../types/appliance';
import type { Obstacle, RoomLayout, WallOrientation } from '../../types/layout';
import { cabinetFromCatalog } from '../catalogPlacement';
import { boxesOverlap, getApplianceBounds, getCabinetBounds, getObstacleBounds } from '../collision';
import { wallOpenings } from '../openSides';

export interface DesignContext {
  layout: Pick<RoomLayout, 'id' | 'dimensions' | 'walls'>;
  cabinets: PlacedCabinetItem[];
  appliances: PlacedApplianceItem[];
  obstacles: Obstacle[];
  catalog: CatalogItem[];
  // Appliances (and stools, chairs) the business stocks; place_appliance
  // and list_catalogue read it. Optional so a cabinets-only caller (and
  // fillRun's tests) needn't build one.
  applianceCatalog?: ApplianceCatalogItem[];
}

export interface FillRunInput {
  wall: WallOrientation;
  // Where the run starts, from the wall's LEFT corner as you face it.
  fromLeftMm: number;
  // Catalogue ids, left to right; `{ id, widthMm }` for a unit made to a
  // custom width (§163: fit_run's widened unit). Depth and height stay
  // the catalogue's, so the run stays uniform.
  modules: (string | { id: string; widthMm: number })[];
  // Wall units only: the bottom height; default is the catalogue type's.
  bottomMm?: number;
}

export interface FillRunResult {
  placed: PlacedCabinetItem[];
  // Where the run ended (fromLeft of the next free point).
  endFromLeftMm: number;
  // Set when a module couldn't be placed; the run stops there.
  stoppedAt?: { index: number; catalogItemId: string; reason: string };
}

// Front faces into the room: north wall → front south (0°), east → west
// (90°), south → north (180°), west → east (270°). frontDirection's rule.
export const WALL_ROTATION: Record<WallOrientation, 0 | 90 | 180 | 270> = { north: 0, east: 90, south: 180, west: 270 };

export function wallLength(wall: WallOrientation, dims: { widthMm: number; depthMm: number }): number {
  return wall === 'north' || wall === 'south' ? dims.widthMm : dims.depthMm;
}

// The rotated footprint of a unit `widthMm` along the wall and `depthMm`
// into the room, its left end `fromLeftMm` from the wall's left corner.
export function footprintOnWall(wall: WallOrientation, fromLeftMm: number, widthMm: number, depthMm: number, dims: { widthMm: number; depthMm: number }) {
  const W = dims.widthMm;
  const D = dims.depthMm;
  switch (wall) {
    case 'north':
      return { x: fromLeftMm, y: 0, w: widthMm, d: depthMm };
    case 'south':
      return { x: W - fromLeftMm - widthMm, y: D - depthMm, w: widthMm, d: depthMm };
    case 'east':
      return { x: W - depthMm, y: fromLeftMm, w: depthMm, d: widthMm };
    case 'west':
      return { x: 0, y: D - fromLeftMm - widthMm, w: depthMm, d: widthMm };
  }
}

const moduleId = (m: FillRunInput['modules'][number]) => (typeof m === 'string' ? m : m.id);

export function fillRun(ctx: DesignContext, input: FillRunInput, newId: () => string = () => crypto.randomUUID()): FillRunResult {
  const dims = ctx.layout.dimensions;
  const length = wallLength(input.wall, dims);
  const windows = wallOpenings(ctx.layout.walls.find((w) => w.orientation === input.wall)).filter((o) => o.kind === 'window');
  const placed: PlacedCabinetItem[] = [];
  let at = input.fromLeftMm;

  const stop = (index: number, reason: string): FillRunResult => ({
    placed,
    endFromLeftMm: at,
    stoppedAt: { index, catalogItemId: moduleId(input.modules[index]), reason },
  });

  for (let i = 0; i < input.modules.length; i++) {
    const m = input.modules[i];
    const found = ctx.catalog.find((c) => c.id === moduleId(m));
    if (!found) return stop(i, `No catalogue item with id "${moduleId(m)}". Use list_catalogue for valid ids.`);
    const item = typeof m === 'string' ? found : { ...found, widthMm: m.widthMm };
    if (!(item.widthMm > 0)) return stop(i, `${found.label}: a custom width must be more than 0 mm.`);
    if (at < 0 || at + item.widthMm > length + 0.5) {
      return stop(i, `${item.label} (${item.widthMm} mm) would end at ${at + item.widthMm} mm, past the end of the ${input.wall} wall (${length} mm).`);
    }

    const fp = footprintOnWall(input.wall, at, item.widthMm, item.depthMm, dims);
    const cx = fp.x + fp.w / 2;
    const cy = fp.y + fp.d / 2;
    const unit: PlacedCabinetItem = {
      ...cabinetFromCatalog(item, ctx.layout.id, { x: cx - item.widthMm / 2, y: cy - item.depthMm / 2 }, newId()),
      rotationDeg: WALL_ROTATION[input.wall],
    };
    if (item.moduleType === 'wall-cabinet' && input.bottomMm !== undefined) unit.elevationMm = input.bottomMm;

    const box = getCabinetBounds(unit);
    const clash =
      [...ctx.cabinets, ...placed].find((c) => boxesOverlap(box, getCabinetBounds(c)))?.moduleType ??
      ctx.appliances.find((a) => boxesOverlap(box, getApplianceBounds(a)))?.applianceType ??
      ctx.obstacles.find((o) => boxesOverlap(box, getObstacleBounds(o)))?.type;
    if (clash) return stop(i, `${item.label} at ${at}–${at + item.widthMm} mm on the ${input.wall} wall clashes with a ${clash} already there.`);

    // Openings measure from the wall's START (low x or y); compare in that frame.
    const start = input.wall === 'north' || input.wall === 'east' ? at : length - at - item.widthMm;
    const top = unit.elevationMm + unit.heightMm;
    const covered = windows.find((o) => o.offsetMm < start + item.widthMm && o.offsetMm + o.widthMm > start && o.sillMm < top && o.sillMm + o.heightMm > unit.elevationMm);
    if (covered) return stop(i, `${item.label} would cover the window on the ${input.wall} wall.`);

    placed.push(unit);
    at += item.widthMm;
  }
  return { placed, endFromLeftMm: at };
}
