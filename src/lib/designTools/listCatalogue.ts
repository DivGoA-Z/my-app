// src/lib/designTools/listCatalogue.ts
//
// The design agent's list_catalogue tool (§161): what the business
// stocks, as short rows the agent can choose ids from. Every other tool
// takes catalogue ids, never free sizes, so the agent can only design
// with things the business can actually make or buy (and that the quote
// can price). Rows are compact on purpose: the full catalogue row
// (panels, boards, model files) is noise to a planner and costs tokens.

import type { ApplianceType } from '../../types/appliance';
import type { ModuleType } from '../../types/cabinet';
import type { DesignContext } from './fillRun';

export interface CatalogueRow {
  id: string;
  label: string;
  // A cabinet's moduleType or an appliance's applianceType.
  type: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  // Appliances only: the catalogue's bottom height (a hob 850, a chimney 1650).
  elevationMm?: number;
  priceRupees: number;
}

export interface ListCatalogueInput {
  kind?: 'cabinets' | 'appliances' | 'all';
  // Narrow to one moduleType or applianceType, e.g. "base-cabinet", "stove".
  type?: ModuleType | ApplianceType;
}

export function listCatalogue(ctx: Pick<DesignContext, 'catalog' | 'applianceCatalog'>, input: ListCatalogueInput = {}): { cabinets: CatalogueRow[]; appliances: CatalogueRow[] } {
  const kind = input.kind ?? 'all';
  const keep = (type: string) => input.type === undefined || input.type === type;
  const bySize = (a: CatalogueRow, b: CatalogueRow) => a.type.localeCompare(b.type) || a.widthMm - b.widthMm || a.label.localeCompare(b.label);
  const cabinets =
    kind === 'appliances'
      ? []
      : ctx.catalog
          .filter((c) => keep(c.moduleType))
          .map((c) => ({ id: c.id, label: c.label, type: c.moduleType, widthMm: c.widthMm, depthMm: c.depthMm, heightMm: c.heightMm, priceRupees: c.unitPrice }))
          .sort(bySize);
  const appliances =
    kind === 'cabinets'
      ? []
      : (ctx.applianceCatalog ?? [])
          .filter((a) => keep(a.applianceType))
          .map((a) => ({
            id: a.id,
            label: a.label,
            type: a.applianceType,
            widthMm: a.widthMm,
            depthMm: a.depthMm,
            heightMm: a.heightMm,
            elevationMm: a.defaultElevationMm,
            priceRupees: a.unitPrice,
          }))
          .sort(bySize);
  return { cabinets, appliances };
}
