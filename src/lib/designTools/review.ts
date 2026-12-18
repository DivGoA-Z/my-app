// src/lib/designTools/review.ts
//
// The design agent's run_checks and price tools (§161): what the
// designer sees in the editor's warnings and the Quote tab, as short
// text and numbers the agent can act on. Both call the SAME functions
// the editor does (detectCollisions, checkKitchenErgonomics,
// calculateBOM) so the agent is never judged by a second, drifting copy
// of the rules.
//
// One difference, on purpose: these read the STORED cabinets, as every
// editing tool does (§61). Under "carcass only" depth a cabinet stands
// a shutter's thickness further forward than stored, which the editor's
// collision readout counts; that is a few millimetres the designer sees
// when the agent's design opens.

import type { PlacedApplianceItem } from '../../types/appliance';
import type { PlacedCabinetItem } from '../../types/cabinet';
import type { RoomLayout } from '../../types/layout';
import { detectCollisions } from '../collision';
import { checkKitchenErgonomics } from '../kitchenChecks';
import { calculateBOM, type PricingContext } from '../bom';
import { sizeDeviation, type StandardSizes } from '../standardSizes';

export interface CheckFinding {
  kind: 'clash' | 'layout' | 'size';
  message: string;
  itemIds: string[];
}

// `standard` (§163): the business's depth × height per kind of unit. Given,
// every placed cabinet off it is a finding, so a run's counter and
// wall-unit line stay level; only widths vary.
export function runChecks(args: { layout: RoomLayout; cabinets: PlacedCabinetItem[]; appliances: PlacedApplianceItem[]; standard?: StandardSizes }): CheckFinding[] {
  const { layout, cabinets, appliances, standard } = args;
  const name = (id: string) => {
    const c = cabinets.find((x) => x.id === id);
    if (c) return `${c.moduleType} ${c.widthMm} mm (${id})`;
    const a = appliances.find((x) => x.id === id);
    if (a) return `${a.applianceType} (${id})`;
    const o = layout.obstacles.find((x) => x.id === id);
    return o ? `${o.type} (${id})` : id;
  };
  const clashes = detectCollisions(cabinets, layout.obstacles, appliances).collisions.map((c) => ({
    kind: 'clash' as const,
    message: `${name(c.itemId)} overlaps ${name(c.withId)}.`,
    itemIds: [c.itemId, c.withId],
  }));
  const layoutFindings = checkKitchenErgonomics(layout, cabinets, appliances).map((f) => ({
    kind: 'layout' as const,
    message: f.message,
    itemIds: f.itemIds ?? [],
  }));
  const sizes = standard
    ? cabinets.flatMap((c) => {
        const dev = sizeDeviation(c, standard);
        if (!dev) return [];
        const parts = [
          dev.depthMm !== undefined ? `depth ${c.depthMm} (standard ${dev.depthMm})` : '',
          dev.heightMm !== undefined ? `height ${c.heightMm} (standard ${dev.heightMm})` : '',
        ].filter(Boolean);
        return [{ kind: 'size' as const, message: `${name(c.id)} is off the standard size: ${parts.join(', ')}. Use a standard unit so the run lines up.`, itemIds: [c.id] }];
      })
    : [];
  return [...clashes, ...layoutFindings, ...sizes];
}

export interface PriceResult {
  // What the customer would be charged, ₹, margin included.
  grandTotal: number;
  marginPercent: number;
  // Cost before margin, by part, ₹.
  cabinets: number;
  appliances: number;
  countertop: number;
  surfaces: number;
  cabinetCount: number;
  note: string;
}

// The pricing context is the caller's (the business's own rates,
// finishes and construction), required like everywhere else (§2): a
// defaulted context priced hardware at ₹0, twice.
export function priceDesign(cabinets: PlacedCabinetItem[], appliances: PlacedApplianceItem[], ctx: PricingContext): PriceResult {
  const s = calculateBOM(cabinets, appliances, ctx);
  return {
    grandTotal: Math.round(s.grandTotal),
    marginPercent: s.marginPercent,
    cabinets: Math.round(s.lineItems.reduce((sum, l) => sum + l.lineTotal, 0)),
    appliances: Math.round(s.applianceSubtotal),
    countertop: Math.round(s.countertopSubtotal),
    surfaces: Math.round(s.surfaceSubtotal),
    cabinetCount: s.lineItems.reduce((n, l) => n + l.quantity, 0),
    note: 'An estimate on the business’s current rates for comparing options, not a quote. The designer freezes the quote.',
  };
}
