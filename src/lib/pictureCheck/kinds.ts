// src/lib/pictureCheck/kinds.ts
//
// The kinds of item the checklist counts and the blind inspector reports
// (§174-§175). Its own file so the Worker (worker/checkHandler.ts) can
// load the inspectors' definitions without the brief builder.

// What the blind inspector counts (spec Step 5): always the full list, so
// the list itself gives nothing away.
export const ITEM_KINDS = [
  'chimney',
  'hob',
  'sink',
  'tap',
  'fridge',
  'oven',
  'microwave',
  'dishwasher',
  'water_purifier',
  'window',
  'door',
  'pendant',
  'stool',
  'island',
  'tall_unit',
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
