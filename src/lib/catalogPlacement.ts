// src/lib/catalogPlacement.ts
//
// A catalogue cabinet as a placed one: the ONE place that copies a
// catalogue row's values onto a new PlacedCabinetItem. Shared by the
// Cabinets toolbar and the design agent's tools (§155), so a cabinet
// placed either way starts identical.

import type { CatalogItem } from '../types/Catalog';
import type { PlacedCabinetItem } from '../types/cabinet';
import { getDefaultElevationMm } from './cabinetGeometry';

export function cabinetFromCatalog(item: CatalogItem, layoutId: string, at: { x: number; y: number }, id: string = crypto.randomUUID()): PlacedCabinetItem {
  return {
    id,
    layoutId,
    moduleType: item.moduleType,
    x: at.x,
    y: at.y,
    widthMm: item.widthMm,
    depthMm: item.depthMm,
    heightMm: item.heightMm,
    elevationMm: getDefaultElevationMm(item.moduleType),
    rotationDeg: 0,
    material: item.material,
    carcassBoardId: item.carcassBoardId,
    finishId: item.finishId,
    frontLayout: item.frontLayout,
    handleId: item.handleId,
    panels: item.panels ? structuredClone(item.panels) : undefined,
    extraParts: item.extraParts ? structuredClone(item.extraParts) : undefined,
    unitPrice: item.unitPrice,
    quantity: 1,
  };
}
