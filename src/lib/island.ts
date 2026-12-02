// src/lib/island.ts
//
// Islands (§159): floor units with a countertop that stand free of the
// walls (their back isn't against one), grouped when they touch. What an
// island needs that a wall run doesn't: a finished back (it shows), room
// to walk all round (1,000 mm), and often a seating overhang along one
// long side for stools to tuck under.

import type { PlacedCabinetItem } from '../types/cabinet';
import type { PlacedApplianceItem } from '../types/appliance';
import type { RoomLayout } from '../types/layout';
import { currentFootprintRect } from './footprint';
import { carriesCountertop } from './cabinetGeometry';
import { backWall } from './wallView';
import { isAgainstWall, touchesFloor } from './surfaceAreas';
import { applianceFootprint } from './applianceGeometry';
import { overhangByWorldSide, worldSideOf, SEATING_OVERHANG_MM, type WorldSide } from './countertop';
import type { KitchenCheckFinding } from './kitchenChecks';

export const ISLAND_WALKWAY_MM = 1000;
const TOUCH_MM = 5;

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
const boxOf = (r: { x: number; y: number; widthMm: number; depthMm: number }): Box => ({ minX: r.x, minY: r.y, maxX: r.x + r.widthMm, maxY: r.y + r.depthMm });
const touches = (a: Box, b: Box) => a.minX <= b.maxX + TOUCH_MM && b.minX <= a.maxX + TOUCH_MM && a.minY <= b.maxY + TOUCH_MM && b.minY <= a.maxY + TOUCH_MM;

export function isIslandUnit(c: PlacedCabinetItem, dims: { widthMm: number; depthMm: number }): boolean {
  return carriesCountertop(c) && !isAgainstWall(backWall(c.rotationDeg), currentFootprintRect(c), dims.widthMm, dims.depthMm);
}

// Island units, grouped when they touch.
export function islandGroups(cabinets: PlacedCabinetItem[], dims: { widthMm: number; depthMm: number }): PlacedCabinetItem[][] {
  const units = cabinets.filter((c) => isIslandUnit(c, dims));
  const groups: PlacedCabinetItem[][] = [];
  const seen = new Set<string>();
  for (const u of units) {
    if (seen.has(u.id)) continue;
    const group: PlacedCabinetItem[] = [];
    const stack = [u];
    seen.add(u.id);
    while (stack.length) {
      const c = stack.pop()!;
      group.push(c);
      for (const o of units) {
        if (!seen.has(o.id) && touches(boxOf(currentFootprintRect(c)), boxOf(currentFootprintRect(o)))) {
          seen.add(o.id);
          stack.push(o);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

// Whether this unit's back is covered by another unit back-to-back.
function backCovered(c: PlacedCabinetItem, others: PlacedCabinetItem[]): boolean {
  const b = boxOf(currentFootprintRect(c));
  const side = worldSideOf(c.rotationDeg, 'back');
  return others.some((o) => {
    if (o.id === c.id) return false;
    const ob = boxOf(currentFootprintRect(o));
    const overlapX = Math.min(b.maxX, ob.maxX) - Math.max(b.minX, ob.minX) > TOUCH_MM;
    const overlapY = Math.min(b.maxY, ob.maxY) - Math.max(b.minY, ob.minY) > TOUCH_MM;
    if (side === 'minY') return overlapX && Math.abs(ob.maxY - b.minY) <= TOUCH_MM;
    if (side === 'maxY') return overlapX && Math.abs(ob.minY - b.maxY) <= TOUCH_MM;
    if (side === 'minX') return overlapY && Math.abs(ob.maxX - b.minX) <= TOUCH_MM;
    return overlapY && Math.abs(ob.minX - b.maxX) <= TOUCH_MM;
  });
}

// "Seating overhang on this island": 300 mm on the free back of every unit
// in the island (not on a back covered by another unit back-to-back).
export function seatingOverhangPatches(unit: PlacedCabinetItem, cabinets: PlacedCabinetItem[], dims: { widthMm: number; depthMm: number }): { id: string; slabOverhang: PlacedCabinetItem['slabOverhang'] }[] {
  const group = islandGroups(cabinets, dims).find((g) => g.some((c) => c.id === unit.id)) ?? [];
  return group.filter((c) => !backCovered(c, group)).map((c) => ({ id: c.id, slabOverhang: { ...c.slabOverhang, back: SEATING_OVERHANG_MM } }));
}

// The island's outline, slab included.
function islandBox(group: PlacedCabinetItem[]): Box {
  const boxes = group.map((c) => {
    const b = boxOf(currentFootprintRect(c));
    const o = overhangByWorldSide(c);
    return { minX: b.minX - o.minX, minY: b.minY - o.minY, maxX: b.maxX + o.maxX, maxY: b.maxY + o.maxY };
  });
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

const DIRECTION_WORDS: Record<WorldSide, string> = { minY: 'north', maxY: 'south', minX: 'west', maxX: 'east' };

export function checkIslands(layout: RoomLayout, cabinets: PlacedCabinetItem[], appliances: PlacedApplianceItem[]): KitchenCheckFinding[] {
  const dims = layout.dimensions;
  const findings: KitchenCheckFinding[] = [];
  const groups = islandGroups(cabinets, dims);
  groups.forEach((group, i) => {
    const ids = group.map((c) => c.id);
    const name = groups.length > 1 ? `Island ${i + 1}` : 'The island';
    // A back that shows, with no seating overhang over it.
    const bare = group.filter((c) => !backCovered(c, group) && (c.slabOverhang?.back ?? 0) < SEATING_OVERHANG_MM / 2);
    if (bare.length) {
      findings.push({ id: `island-back-${ids[0]}`, message: `${name}'s back shows on ${bare.length} unit${bare.length === 1 ? '' : 's'}: plan a finished back panel (and check it's in the quote), or add a seating overhang.`, itemIds: bare.map((c) => c.id) });
    }
    // Walkway: the gap to the nearest wall or floor-standing item, each way.
    const box = islandBox(group);
    const others = [
      ...cabinets.filter((c) => !ids.includes(c.id) && touchesFloor(c.elevationMm)).map((c) => boxOf(currentFootprintRect(c))),
      ...appliances.filter((a) => touchesFloor(a.elevationMm)).map((a) => boxOf(applianceFootprint(a))),
    ];
    const gap: Record<WorldSide, number> = { minY: box.minY, maxY: dims.depthMm - box.maxY, minX: box.minX, maxX: dims.widthMm - box.maxX };
    for (const o of others) {
      const overlapX = Math.min(box.maxX, o.maxX) > Math.max(box.minX, o.minX);
      const overlapY = Math.min(box.maxY, o.maxY) > Math.max(box.minY, o.minY);
      if (overlapX && o.maxY <= box.minY) gap.minY = Math.min(gap.minY, box.minY - o.maxY);
      if (overlapX && o.minY >= box.maxY) gap.maxY = Math.min(gap.maxY, o.minY - box.maxY);
      if (overlapY && o.maxX <= box.minX) gap.minX = Math.min(gap.minX, box.minX - o.maxX);
      if (overlapY && o.minX >= box.maxX) gap.maxX = Math.min(gap.maxX, o.minX - box.maxX);
    }
    for (const side of ['minY', 'maxY', 'minX', 'maxX'] as WorldSide[]) {
      if (gap[side] < ISLAND_WALKWAY_MM) {
        findings.push({
          id: `island-walkway-${ids[0]}-${side}`,
          message: `${name}: only ${Math.round(gap[side])} mm to walk on its ${DIRECTION_WORDS[side]} side (slab included); leave at least ${ISLAND_WALKWAY_MM} mm.`,
          itemIds: ids,
        });
      }
    }
  });
  return findings;
}
