// src/lib/surfacePatches.ts
//
// Patches (§158): a rectangle of another finish on a wall, the floor or
// the ceiling. Priced on what can actually be SEEN of it: its area minus
// doors and windows in it and anything standing in front of it (units,
// appliances, pillars), the same things that make the base finish's
// exposed area smaller. That visible area is charged at the patch's
// finish and taken off the surface's own exposed area, so it is never
// charged twice. A patch on an open side (§146) doesn't exist.

import type { PlacedCabinetItem } from '../types/cabinet';
import type { PlacedApplianceItem } from '../types/appliance';
import type { RoomLayout, SurfacePatch, WallOrientation } from '../types/layout';
import { computeWallElevationItems, touchesFloor } from './surfaceAreas';
import { wallOpenings } from './openSides';
import { currentFootprintRect } from './footprint';
import { applianceFootprint } from './applianceGeometry';

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const WALLS: WallOrientation[] = ['north', 'east', 'south', 'west'];

// Area of the union of `blockers` inside `within` (coordinate grid, the
// same approach wallSegments takes, so overlapping blockers count once).
export function coveredAreaMm2(within: Rect, blockers: Rect[]): number {
  const clipped = blockers
    .map((b) => ({ x0: Math.max(b.x0, within.x0), y0: Math.max(b.y0, within.y0), x1: Math.min(b.x1, within.x1), y1: Math.min(b.y1, within.y1) }))
    .filter((b) => b.x1 > b.x0 && b.y1 > b.y0);
  if (!clipped.length) return 0;
  const xs = [...new Set(clipped.flatMap((b) => [b.x0, b.x1]))].sort((a, b) => a - b);
  const ys = [...new Set(clipped.flatMap((b) => [b.y0, b.y1]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2;
      const cy = (ys[j] + ys[j + 1]) / 2;
      if (clipped.some((b) => cx > b.x0 && cx < b.x1 && cy > b.y0 && cy < b.y1)) area += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
    }
  }
  return area;
}

export function patchExists(p: SurfacePatch, layout: Pick<RoomLayout, 'walls'>): boolean {
  if (p.surface === 'floor' || p.surface === 'ceiling') return true;
  return !layout.walls.find((w) => w.orientation === p.surface)?.open;
}

// What hides part of a surface, in that surface's own frame.
function blockersFor(surface: SurfacePatch['surface'], layout: RoomLayout, cabinets: PlacedCabinetItem[], appliances: PlacedApplianceItem[]): Rect[] {
  if (surface === 'ceiling') return [];
  if (surface === 'floor') {
    const rects = [
      ...cabinets.filter((c) => touchesFloor(c.elevationMm)).map(currentFootprintRect),
      ...appliances.filter((a) => touchesFloor(a.elevationMm)).map(applianceFootprint),
      ...layout.obstacles.filter((o) => o.floorToCeiling || touchesFloor(o.elevationMm)).map(currentFootprintRect),
    ];
    return rects.map((r) => ({ x0: r.x, y0: r.y, x1: r.x + r.widthMm, y1: r.y + r.depthMm }));
  }
  const openings = wallOpenings(layout.walls.find((w) => w.orientation === surface)).map((o) => ({ x0: o.offsetMm, y0: o.sillMm, x1: o.offsetMm + o.widthMm, y1: o.sillMm + o.heightMm }));
  const items = computeWallElevationItems(surface, layout, cabinets, appliances).map((i) => ({ x0: i.alongMm, y0: i.bottomMm, x1: i.alongMm + i.extentMm, y1: i.topMm }));
  return [...openings, ...items];
}

// m² of the patch that can be seen.
export function patchVisibleSqM(p: SurfacePatch, layout: RoomLayout, cabinets: PlacedCabinetItem[], appliances: PlacedApplianceItem[]): number {
  if (!patchExists(p, layout) || p.widthMm <= 0 || p.heightMm <= 0) return 0;
  const r = { x0: p.xMm, y0: p.yMm, x1: p.xMm + p.widthMm, y1: p.yMm + p.heightMm };
  const visible = p.widthMm * p.heightMm - coveredAreaMm2(r, blockersFor(p.surface, layout, cabinets, appliances));
  return Math.max(0, visible) / 1e6;
}

export function patchSurfaces(): SurfacePatch['surface'][] {
  return ['floor', 'ceiling', ...WALLS];
}
