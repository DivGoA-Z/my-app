// src/lib/seating.ts
//
// Stools at an island (§160). Along every island unit with a seating
// overhang on its back, one stool per ~600 mm of width, tucked under the
// slab (its near edge 50 mm off the carcass), facing the island. The
// stool chosen from the catalogue is the one whose seat height suits the
// counter best (about 300 mm below it). Plus the check that a stool's
// seat height suits the counter it's at.

import type { PlacedCabinetItem } from '../types/cabinet';
import type { PlacedApplianceItem } from '../types/appliance';
import type { ApplianceCatalogItem } from '../types/Catalog';
import { currentFootprintRect } from './footprint';
import { applianceFootprint } from './applianceGeometry';
import { COUNTERTOP_THICKNESS_MM } from './cabinetGeometry';
import { islandGroups } from './island';
import { worldSideOf, SEATING_OVERHANG_MM } from './countertop';
import { boxesOverlap, getApplianceBounds } from './collision';
import type { KitchenCheckFinding } from './kitchenChecks';

export const STOOL_SPACING_MM = 600;
export const KNEE_GAP_MM = { min: 230, ideal: 300, max: 380 }; // counter top − seat
const TUCK_GAP_MM = 50;

const counterTop = (c: PlacedCabinetItem) => c.elevationMm + c.heightMm + COUNTERTOP_THICKNESS_MM;

export function bestStool(catalog: ApplianceCatalogItem[], counterTopMm: number): ApplianceCatalogItem | undefined {
  return catalog
    .filter((a) => a.applianceType === 'stool')
    .sort((a, b) => Math.abs(counterTopMm - a.heightMm - KNEE_GAP_MM.ideal) - Math.abs(counterTopMm - b.heightMm - KNEE_GAP_MM.ideal))[0];
}

export function stoolsAlongIsland(args: {
  unit: PlacedCabinetItem;
  cabinets: PlacedCabinetItem[];
  appliances: PlacedApplianceItem[];
  catalog: ApplianceCatalogItem[];
  dims: { widthMm: number; depthMm: number };
  layoutId: string;
  newId?: () => string;
}): { placed: PlacedApplianceItem[]; problem?: string } {
  const newId = args.newId ?? (() => crypto.randomUUID());
  const group = islandGroups(args.cabinets, args.dims).find((g) => g.some((c) => c.id === args.unit.id));
  if (!group) return { placed: [], problem: 'This unit isn’t part of an island.' };
  const seated = group.filter((c) => (c.slabOverhang?.back ?? 0) >= SEATING_OVERHANG_MM / 2);
  if (!seated.length) return { placed: [], problem: 'The island has no seating overhang yet: add one first.' };
  const stool = bestStool(args.catalog, counterTop(seated[0]));
  if (!stool) return { placed: [], problem: 'No stool in the catalogue: add one under Catalogue → Appliances (type Stool).' };

  const placed: PlacedApplianceItem[] = [];
  for (const c of seated) {
    const r = currentFootprintRect(c);
    const side = worldSideOf(c.rotationDeg, 'back');
    const alongX = side === 'minY' || side === 'maxY';
    const span = alongX ? r.widthMm : r.depthMm;
    const n = Math.max(1, Math.floor(span / STOOL_SPACING_MM));
    const start = alongX ? r.x : r.y;
    // The stool's footprint is square-ish; place by centre, outward from the back.
    const outward = side === 'minY' || side === 'minX' ? -1 : 1;
    const edge = side === 'minY' ? r.y : side === 'maxY' ? r.y + r.depthMm : side === 'minX' ? r.x : r.x + r.widthMm;
    const across = edge + outward * (TUCK_GAP_MM + stool.depthMm / 2);
    for (let k = 0; k < n; k++) {
      const along = start + (span * (k + 0.5)) / n;
      const cx = alongX ? along : across;
      const cy = alongX ? across : along;
      const item: PlacedApplianceItem = {
        id: newId(),
        layoutId: args.layoutId,
        applianceType: 'stool',
        x: cx - stool.widthMm / 2,
        y: cy - stool.depthMm / 2,
        widthMm: stool.widthMm,
        depthMm: stool.depthMm,
        heightMm: stool.heightMm,
        elevationMm: 0,
        rotationDeg: c.rotationDeg,
        unitPrice: stool.unitPrice,
        quantity: 1,
        catalogItemId: stool.id,
      };
      const box = getApplianceBounds(item);
      if ([...args.appliances, ...placed].some((a) => boxesOverlap(box, getApplianceBounds(a)))) continue;
      placed.push(item);
    }
  }
  return { placed };
}

// A stool whose seat doesn't suit the counter it sits at (the nearest
// counter top within 700 mm). Chairs are for tables, so not checked here.
export function checkSeatHeights(cabinets: PlacedCabinetItem[], appliances: PlacedApplianceItem[]): KitchenCheckFinding[] {
  const counters = cabinets.filter((c) => c.slabOverhang && Object.values(c.slabOverhang).some((v) => (v ?? 0) >= SEATING_OVERHANG_MM / 2));
  return appliances
    .filter((a) => a.applianceType === 'stool')
    .flatMap((s) => {
      const sr = applianceFootprint(s);
      const sx = sr.x + sr.widthMm / 2;
      const sy = sr.y + sr.depthMm / 2;
      const near = counters
        .map((c) => {
          const r = currentFootprintRect(c);
          const dx = Math.max(r.x - sx, 0, sx - (r.x + r.widthMm));
          const dy = Math.max(r.y - sy, 0, sy - (r.y + r.depthMm));
          return { c, d: Math.hypot(dx, dy) };
        })
        .filter((x) => x.d <= 700)
        .sort((a, b) => a.d - b.d)[0];
      if (!near) return [];
      const gap = counterTop(near.c) - s.heightMm;
      if (gap >= KNEE_GAP_MM.min && gap <= KNEE_GAP_MM.max) return [];
      return [
        {
          id: `stool-height-${s.id}`,
          message: `A stool's seat (${s.heightMm} mm) is ${gap} mm below the ${counterTop(near.c)} mm counter: about ${KNEE_GAP_MM.ideal} mm is comfortable (a ${counterTop(near.c) - KNEE_GAP_MM.ideal} mm seat).`,
          itemIds: [s.id, near.c.id],
        },
      ];
    });
}
