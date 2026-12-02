// src/lib/countertop.ts
//
// The countertop slab's overhang per side (§159). A cabinet's own sides
// (front / back / left / right, standing facing its front) mapped to the
// room's four directions, with the designer's overrides on top of the
// standard 20 mm. One rule for the 3D slab, the quote's slab area and
// the image brief, so a seating overhang is drawn and charged the same.

import type { PlacedCabinetItem, SlabOverhang } from '../types/cabinet';
import { COUNTERTOP_OVERHANG_MM } from './cabinetGeometry';
import { currentFootprintRect } from './footprint';

export type WorldSide = 'minX' | 'maxX' | 'minY' | 'maxY';
export type OwnSide = keyof SlabOverhang;

// Plan y grows south. Rotation 0's front faces +y (south): you stand
// south of it looking north, so its left is west (minX).
const SIDES: Record<0 | 90 | 180 | 270, Record<OwnSide, WorldSide>> = {
  0: { front: 'maxY', back: 'minY', left: 'minX', right: 'maxX' },
  90: { front: 'minX', back: 'maxX', left: 'minY', right: 'maxY' },
  180: { front: 'minY', back: 'maxY', left: 'maxX', right: 'minX' },
  270: { front: 'maxX', back: 'minX', left: 'maxY', right: 'minY' },
};

export function worldSideOf(rotationDeg: number, side: OwnSide): WorldSide {
  const r = ((((Math.round(rotationDeg / 90) * 90) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  return SIDES[r][side];
}

// The overhang on each room direction, before any neighbour suppresses it.
export function overhangByWorldSide(item: Pick<PlacedCabinetItem, 'rotationDeg' | 'slabOverhang'>): Record<WorldSide, number> {
  const out: Record<WorldSide, number> = { minX: COUNTERTOP_OVERHANG_MM, maxX: COUNTERTOP_OVERHANG_MM, minY: COUNTERTOP_OVERHANG_MM, maxY: COUNTERTOP_OVERHANG_MM };
  for (const side of ['front', 'back', 'left', 'right'] as OwnSide[]) {
    const v = item.slabOverhang?.[side];
    if (v !== undefined && Number.isFinite(v) && v >= 0) out[worldSideOf(item.rotationDeg, side)] = v;
  }
  return out;
}

// Slab area for one unit, m², with its overhangs (20 mm each side unless
// set: exactly the old formula when nothing is set).
export function slabAreaSqM(item: Pick<PlacedCabinetItem, 'x' | 'y' | 'widthMm' | 'depthMm' | 'rotationDeg' | 'slabOverhang' | 'quantity'>): number {
  const r = currentFootprintRect(item);
  const o = overhangByWorldSide(item);
  return ((r.widthMm + o.minX + o.maxX) / 1000) * ((r.depthMm + o.minY + o.maxY) / 1000) * item.quantity;
}

export const SEATING_OVERHANG_MM = 300;
