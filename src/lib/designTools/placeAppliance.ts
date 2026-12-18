// src/lib/designTools/placeAppliance.ts
//
// The design agent's place_appliance tool (§161): one catalogue
// appliance (or stool, chair), placed one of two ways, both without the
// agent computing a coordinate:
//
//   - against a wall: `wall` + `fromLeftMm`, like fill_run (a fridge,
//     a tall oven housing's neighbour);
//   - centred on something already placed: `centredOn` an item id (a hob
//     on a base unit, a sink on the sink unit, a chimney over the hob).
//     Along the wall it takes the host's centre; across, a chimney backs
//     onto the wall behind the host, everything else is centred in the
//     host's depth. It turns to face the way the host faces.
//
// The bottom height is the catalogue row's (a hob 850, a chimney 1650),
// the same as the editor's Add, unless `elevationMm` is given.
//
// Checked like fill_run: inside the room, and no clash with anything at
// the same height, except the host itself (a sink set into its sink
// unit is the point). A failure places nothing and says why.

import type { PlacedApplianceItem } from '../../types/appliance';
import type { WallOrientation } from '../../types/layout';
import { currentFootprintRect } from '../footprint';
import { boxesOverlap, getApplianceBounds, getCabinetBounds, getObstacleBounds } from '../collision';
import { backWall } from '../wallView';
import { isAgainstWall } from '../surfaceAreas';
import { WALL_ROTATION, footprintOnWall, type DesignContext } from './fillRun';

export type PlaceApplianceInput = { catalogItemId: string; elevationMm?: number } & (
  | { wall: WallOrientation; fromLeftMm: number; centredOn?: undefined }
  | { centredOn: string; wall?: undefined; fromLeftMm?: undefined }
);

export interface PlaceApplianceResult {
  placed?: PlacedApplianceItem;
  problem?: string;
}

export function placeAppliance(ctx: DesignContext, input: PlaceApplianceInput, newId: () => string = () => crypto.randomUUID()): PlaceApplianceResult {
  const item = (ctx.applianceCatalog ?? []).find((a) => a.id === input.catalogItemId);
  if (!item) return { problem: `No appliance in the catalogue with id "${input.catalogItemId}". Use list_catalogue for valid ids.` };
  const dims = ctx.layout.dimensions;

  let rotationDeg: 0 | 90 | 180 | 270;
  let fp: { x: number; y: number; w: number; d: number };
  let hostId: string | undefined;
  if (input.centredOn !== undefined) {
    const host = ctx.cabinets.find((c) => c.id === input.centredOn) ?? ctx.appliances.find((a) => a.id === input.centredOn);
    if (!host) return { problem: `Nothing placed has id "${input.centredOn}".` };
    hostId = host.id;
    rotationDeg = host.rotationDeg;
    const hr = currentFootprintRect(host);
    const horizontal = rotationDeg === 0 || rotationDeg === 180;
    const w = horizontal ? item.widthMm : item.depthMm;
    const d = horizontal ? item.depthMm : item.widthMm;
    let x = hr.x + (hr.widthMm - w) / 2;
    let y = hr.y + (hr.depthMm - d) / 2;
    if (item.applianceType === 'chimney') {
      const wall = backWall(rotationDeg);
      const atWall = isAgainstWall(wall, hr, dims.widthMm, dims.depthMm);
      if (wall === 'north') y = atWall ? 0 : hr.y;
      if (wall === 'south') y = atWall ? dims.depthMm - d : hr.y + hr.depthMm - d;
      if (wall === 'west') x = atWall ? 0 : hr.x;
      if (wall === 'east') x = atWall ? dims.widthMm - w : hr.x + hr.widthMm - w;
    }
    fp = { x, y, w, d };
  } else {
    rotationDeg = WALL_ROTATION[input.wall];
    fp = footprintOnWall(input.wall, input.fromLeftMm, item.widthMm, item.depthMm, dims);
  }

  if (fp.x < -0.5 || fp.y < -0.5 || fp.x + fp.w > dims.widthMm + 0.5 || fp.y + fp.d > dims.depthMm + 0.5) {
    return { problem: `${item.label} would stand partly outside the room.` };
  }

  const cx = fp.x + fp.w / 2;
  const cy = fp.y + fp.d / 2;
  const placed: PlacedApplianceItem = {
    id: newId(),
    layoutId: ctx.layout.id,
    applianceType: item.applianceType,
    x: cx - item.widthMm / 2,
    y: cy - item.depthMm / 2,
    widthMm: item.widthMm,
    depthMm: item.depthMm,
    heightMm: item.heightMm,
    elevationMm: input.elevationMm ?? item.defaultElevationMm,
    rotationDeg,
    unitPrice: item.unitPrice,
    quantity: 1,
    // Same as the editor's Add (ApplianceToolbar): which row it came from,
    // so its 3D model resolves from that row.
    catalogItemId: item.id,
  };

  const box = getApplianceBounds(placed);
  const clash =
    ctx.cabinets.find((c) => c.id !== hostId && boxesOverlap(box, getCabinetBounds(c)))?.moduleType ??
    ctx.appliances.find((a) => a.id !== hostId && boxesOverlap(box, getApplianceBounds(a)))?.applianceType ??
    ctx.obstacles.find((o) => boxesOverlap(box, getObstacleBounds(o)))?.type;
  if (clash) return { problem: `${item.label} there clashes with a ${clash} already placed.` };
  return { placed };
}
