// src/lib/importExport/cabinetImportExport.ts
//
// The cabinet catalogue's own Excel round trip — the pilot for
// docs/PRINCIPLES.md's "Inventory import and export" design. Deferred
// from the sheet on purpose: `frontLayout` (a nested discriminated-
// union JSONB — drawer counts, hinge side, mixed-front rows) and
// `handleId`. Flattening that union into spreadsheet columns would be
// real design work for a feature nobody asked for; this sheet covers
// what a business actually bulk-edits — label, category, module type,
// dimensions, material, finish, price. Both stay in-app-only edits via
// the existing Front Picker — as do panels, carcass board and extra
// parts (Cabinet Designer). All of them are carried over untouched on an
// update; see the comment where each row is built.
//
// MATCH KEY: the row's own `id`, not a separate business-assigned
// code — none of the catalogues has one today (see DECISIONS.md), and
// the id already does exactly what a match key needs to: present in
// the sheet = update that row; blank = insert a new one. The exported
// sheet always carries the id column so a normal edit-and-reupload
// round trip preserves it untouched; nothing asks a business to type
// or read a UUID.
//
// `finishId` (a UUID FK) round-trips through the finish's LABEL
// instead — nobody should have to type a UUID into Excel. Resolved
// against the CURRENT finish catalogue at import time.

import type { CatalogItem } from '../../types/Catalog';
import type { ModuleType, MaterialType } from '../../types/cabinet';
import { clampCount, type FrontKind, type FrontLayout } from '../../types/front';
import type { SurfaceFinish } from '../../types/finish';
import {
  buildWorkbookBlob,
  readFirstSheetRows,
  requiredString,
  positiveNumber,
  nonNegativeNumber,
  enumValue,
  resolveRowId,
  flagDuplicateMatchedIds,
  isMarkedForDeletion,
  finalizeRowErrors,
  DELETE_MARKER_HEADER,
} from './xlsxHelpers';

// Duplicated from InventoryManager.tsx's own MODULE_TYPES/MATERIALS
// consts rather than imported — those are local to that component
// file, not exported, and re-deriving a short literal list here is
// simpler than changing that file just to share it. Keep in sync by
// hand if a module type or material is ever added.
const MODULE_TYPES: readonly ModuleType[] = [
  'base-cabinet',
  'wall-cabinet',
  'tall-unit',
  'sink-unit',
  'cylinder-trolley',
  'drawer-unit',
  'corner-blind',
  'corner-magic',
  'corner-carousel',
  'pantry-unit',
];

const MATERIALS: readonly MaterialType[] = ['HDMR', 'Plywood', 'MDF', 'Particle Board', 'BWP'];

const SHEET_NAME = 'Cabinets';
const HEADERS = [
  'id',
  'label',
  'category',
  'module_type',
  'width_mm',
  'depth_mm',
  'height_mm',
  'material',
  'finish',
  'front',
  'unit_price',
  DELETE_MARKER_HEADER,
] as const;

// The front as a short code (§162): the kind, plus a count or hinge where
// the kind has one ("drawers:3", "single-door:right", "open-shelf:2").
// Enough for a business to set up a catalogue from a sheet; glass, handle
// direction, drawer heights and stacked (mixed) fronts stay in-app edits,
// and are kept when the row's code is left as it was downloaded.
const SHEET_FRONT_KINDS: readonly FrontKind[] = [
  'single-door',
  'double-door',
  'drawers',
  'trolley',
  'open-shelf',
  'lift-up',
  'false-front',
  'appliance-housing',
];
const COUNTED: FrontKind[] = ['drawers', 'trolley', 'open-shelf'];
export const MIXED_FRONT_CODE = 'mixed (edit in the app)';

export function frontCode(layout: FrontLayout | undefined): string {
  if (!layout) return '';
  if (layout.kind === 'mixed' || layout.kind === 'tambour') return MIXED_FRONT_CODE;
  if (COUNTED.includes(layout.kind)) return `${layout.kind}:${clampCount(layout.count)}`;
  if (layout.kind === 'single-door' && layout.hinge === 'right') return 'single-door:right';
  return layout.kind;
}

// Blank → keep the stored front (a new row gets its type's default);
// the same code as the stored front → keep it whole (glass and all).
export function parseFrontCode(text: string, prior: FrontLayout | undefined): { value?: FrontLayout; error?: string } {
  const code = text.trim().toLowerCase();
  if (!code || code === MIXED_FRONT_CODE || code === frontCode(prior)) return { value: prior };
  const [kind, arg] = code.split(':').map((x) => x.trim());
  if (!SHEET_FRONT_KINDS.includes(kind as FrontKind)) {
    return { error: `front "${text}" isn't one of: ${SHEET_FRONT_KINDS.join(', ')} (a count after a colon for drawers, trolley, open-shelf; "single-door:right" for a right hinge).` };
  }
  const k = kind as FrontKind;
  if (COUNTED.includes(k)) {
    const n = arg === undefined ? 1 : Number(arg);
    if (!Number.isInteger(n) || n < 1 || n > 8) return { error: `front "${text}": the count after the colon must be 1 to 8.` };
    return { value: { kind: k, count: n } };
  }
  if (k === 'single-door') return { value: { kind: k, hinge: arg === 'right' ? 'right' : 'left' } };
  return { value: { kind: k } };
}

export function exportCabinetCatalogXlsx(items: CatalogItem[], finishes: SurfaceFinish[]): Blob {
  const finishLabelById = new Map(finishes.map((f) => [f.id, f.label]));

  const dataRows = items.map((item) => ({
    id: item.id,
    label: item.label,
    category: item.category,
    module_type: item.moduleType,
    width_mm: item.widthMm,
    depth_mm: item.depthMm,
    height_mm: item.heightMm,
    material: item.material,
    finish: finishLabelById.get(item.finishId) ?? '',
    front: frontCode(item.frontLayout),
    unit_price: item.unitPrice,
    delete: '',
  }));

  const instructionRows = [
    { column: 'id', meaning: 'Leave BLANK to add a new cabinet. Leave an existing value UNTOUCHED to update that row — do not type your own.', unit: '—', allowed_values: '—', example: '(blank for a new row)' },
    { column: 'label', meaning: "Your own name for this piece, shown on the toolbar button.", unit: 'text', allowed_values: '—', example: 'Base Cabinet 600' },
    { column: 'category', meaning: 'Free grouping label you choose.', unit: 'text', allowed_values: '—', example: 'Base' },
    { column: 'module_type', meaning: 'What kind of cabinet this is.', unit: '—', allowed_values: MODULE_TYPES.join(', '), example: 'base-cabinet' },
    { column: 'width_mm', meaning: 'Cabinet width.', unit: 'mm', allowed_values: 'positive number', example: 600 },
    { column: 'depth_mm', meaning: 'Cabinet depth.', unit: 'mm', allowed_values: 'positive number', example: 600 },
    { column: 'height_mm', meaning: 'Cabinet height.', unit: 'mm', allowed_values: 'positive number', example: 850 },
    { column: 'material', meaning: 'Carcass substrate — costing only, never visible.', unit: '—', allowed_values: MATERIALS.join(', '), example: 'HDMR' },
    { column: 'finish', meaning: 'Must match an existing finish\'s name exactly (see Manage Inventory → Finishes). Blank: your first finish; change it in the app.', unit: '—', allowed_values: 'any finish label in your catalogue, or blank', example: 'Merino Walnut 4102 (Laminate)' },
    { column: 'front', meaning: 'The front. A count after a colon for drawers, trolley and open shelves; single-door:right for a right hinge. Blank keeps the current front (a new row gets its type\'s usual one). Glass, drawer heights and stacked fronts are set in the app.', unit: '—', allowed_values: `${SHEET_FRONT_KINDS.join(', ')}`, example: 'drawers:3' },
    { column: 'unit_price', meaning: 'A REFERENCE price only, shown when browsing the catalogue — this no longer feeds the quote at all. Every real cost (material, finish, hardware, fabrication, labour, margin) is computed live from this cabinet\'s own attributes and your rate card. Leave at 0, or fill in an estimate for your own browsing convenience.', unit: '₹', allowed_values: '0 or more', example: 0 },
    { column: 'delete', meaning: 'Type DELETE (any case) to remove this cabinet when you commit. Leave blank to keep/update it. Has no effect on a blank-id (new) row — there\'s nothing yet to delete.', unit: '—', allowed_values: 'DELETE, or blank', example: '(blank)' },
    { column: '(not on this sheet)', meaning: 'Front configuration (doors/drawers) and handle are edited in the app only, from each cabinet\'s Front Picker — not bulk-editable here.', unit: '—', allowed_values: '—', example: '—' },
  ];

  return buildWorkbookBlob([
    { name: SHEET_NAME, headers: [...HEADERS], rows: dataRows },
    {
      name: 'Instructions',
      headers: ['column', 'meaning', 'unit', 'allowed_values', 'example'],
      rows: instructionRows,
    },
  ]);
}

export interface ParsedCabinetRow {
  // 1-based, matching the row number a business would see if they
  // opened the sheet again — header is row 1, so the first data row
  // is 2.
  rowNumber: number;
  isNew: boolean;
  markedForDeletion: boolean;
  data: CatalogItem;
  errors: string[];
}

export async function parseCabinetCatalogFile(
  file: File,
  existing: CatalogItem[],
  finishes: SurfaceFinish[]
): Promise<ParsedCabinetRow[]> {
  const rows = await readFirstSheetRows(file);
  return parseCabinetCatalogRows(rows, existing, finishes);
}

export function parseCabinetCatalogRows(
  rows: Record<string, string>[],
  existing: CatalogItem[],
  finishes: SurfaceFinish[]
): ParsedCabinetRow[] {
  const existingById = new Map(existing.map((item) => [item.id, item]));
  const finishIdByLabel = new Map(finishes.map((f) => [f.label.trim().toLowerCase(), f.id]));
  const fallbackFinishId = finishes[0]?.id ?? '';
  const now = new Date().toISOString();

  const parsed = rows.map((row, index) => {
    const errors: string[] = [];

    // Doesn't get a review-grid input to "fix" — the real fix for an
    // unknown id is either clearing the cell (adds as new) or
    // correcting it back to the original file's value, neither of
    // which belongs in a free-text box next to the other, genuinely
    // editable fields.
    const resolved = resolveRowId(row.id ?? '', existingById);
    const { id, isNew } = resolved;
    if (resolved.error) errors.push(resolved.error);
    const createdAt = !isNew ? existingById.get(id)!.createdAt : now;

    const label = requiredString(row.label ?? '', 'label');
    if (label.error) errors.push(label.error);

    const category = requiredString(row.category ?? '', 'category');
    if (category.error) errors.push(category.error);

    const moduleType = enumValue(row.module_type ?? '', 'module_type', MODULE_TYPES);
    if (moduleType.error) errors.push(moduleType.error);

    const widthMm = positiveNumber(row.width_mm ?? '', 'width_mm');
    if (widthMm.error) errors.push(widthMm.error);

    const depthMm = positiveNumber(row.depth_mm ?? '', 'depth_mm');
    if (depthMm.error) errors.push(depthMm.error);

    const heightMm = positiveNumber(row.height_mm ?? '', 'height_mm');
    if (heightMm.error) errors.push(heightMm.error);

    const material = enumValue(row.material ?? '', 'material', MATERIALS);
    if (material.error) errors.push(material.error);

    const finishLabel = (row.finish ?? '').trim();
    const resolvedFinishId = finishLabel ? finishIdByLabel.get(finishLabel.toLowerCase()) : fallbackFinishId || undefined;
    if (!resolvedFinishId) {
      errors.push(`finish "${finishLabel}" doesn't match any finish in your catalogue (Manage Inventory → Finishes) — check spelling.`);
    }

    // nonNegativeNumber, not positiveNumber: unitPrice no longer feeds
    // the live quote at all (docs/DECISIONS.md §15) — it's a reference
    // figure shown when browsing the catalogue, and 0 is the expected,
    // common case now, not an error.
    const unitPrice = nonNegativeNumber(row.unit_price ?? '', 'unit_price');
    if (unitPrice.error) errors.push(unitPrice.error);

    const markedForDeletion = isMarkedForDeletion(row[DELETE_MARKER_HEADER] ?? '');
    const prior = isNew ? undefined : existingById.get(id);
    const front = parseFrontCode(row.front ?? '', prior?.frontLayout);
    if (front.error) errors.push(front.error);

    // Fields the sheet deliberately doesn't carry (see the header) are
    // KEPT from the stored row on an update. FIXED BUG (§54): this used
    // to build the row from the sheet's columns alone, and the save is
    // a whole-row upsert — so re-importing a catalogue silently wiped
    // every updated row's front layout and handle (true since the
    // import was built) and, once they existed, its panels, carcass
    // board and extra parts. A routine "export, fix prices, re-import"
    // reset every product. If the sheet CHANGES a row's material, its
    // chosen board line is dropped (it was for the old material) and the
    // row falls back to the new material's default board.
    const newMaterial = material.value ?? MATERIALS[0];
    const data: CatalogItem = {
      id,
      label: label.value,
      category: category.value,
      moduleType: moduleType.value ?? MODULE_TYPES[0],
      widthMm: widthMm.value,
      depthMm: depthMm.value,
      heightMm: heightMm.value,
      material: newMaterial,
      finishId: resolvedFinishId ?? fallbackFinishId,
      unitPrice: unitPrice.value,
      frontLayout: front.value,
      handleId: prior?.handleId,
      panels: prior?.panels,
      extraParts: prior?.extraParts,
      // Not in the sheet (§147): kept, like the fields above.
      sizeException: prior?.sizeException,
      carcassBoardId: prior && prior.material === newMaterial ? prior.carcassBoardId : undefined,
      createdAt,
      updatedAt: now,
    };

    return {
      rowNumber: index + 2,
      isNew,
      markedForDeletion,
      data,
      errors: finalizeRowErrors(errors, markedForDeletion, isNew),
    };
  });

  flagDuplicateMatchedIds(parsed);

  return parsed;
}

// Re-exported so the review-grid UI can offer real <select> dropdowns
// for the two enum fields when fixing a row inline, instead of a bare
// text input a business could mistype again.
export { MODULE_TYPES, MATERIALS };
