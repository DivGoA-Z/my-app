// scripts/generate-standard-inventory.ts
//
// The STANDARD inventory (§162): one uniform cabinet and appliance list
// meant to REPLACE a business's whole catalogue, not add to it (unlike
// generate-starter-catalogues.ts, whose add-only files are how
// duplicates crept in). Upload each file in Catalogue → Bulk edit via
// Excel and tick "Replace my whole … list with this file".
//
// Uniform on purpose, matching the default standard sizes (§147,
// lib/standardSizes.ts):
//   base 600 deep × 850 high, wall 300 × 700, tall 600 × 2100;
//   corner units 900 × 900 at the base height.
// Only the width varies, on a fixed ladder, so the design agent's
// "fit this wall" can make up any wall from fillers and a widened unit.
// One row per (type, front, width): no two rows mean the same thing.
//
// Every id is blank (all new rows) and every finish is blank (the
// business's first finish; change it in the app). unit_price is 0 for
// cabinets: it's a browsing reference only, the quote prices from parts
// and the rate card (§15). Appliance prices DO reach the quote and are
// PLACEHOLDERS, like every seeded rate.
//
// Run: npx tsx scripts/generate-standard-inventory.ts
// Output: claude-reads/standard-inventory/*.xlsx (gitignored), each
// read back through the app's own parser and checked for errors.

import { mkdirSync, writeFileSync } from 'fs';
import { exportCabinetCatalogXlsx, parseCabinetCatalogRows } from '../src/lib/importExport/cabinetImportExport';
import { exportApplianceCatalogXlsx, parseApplianceCatalogRows } from '../src/lib/importExport/applianceImportExport';
import { readFirstSheetRows } from '../src/lib/importExport/xlsxHelpers';
import { DEFAULT_STANDARD_SIZES as STD } from '../src/lib/standardSizes';
import type { ApplianceCatalogItem, CatalogItem } from '../src/types/Catalog';
import type { MaterialType, ModuleType } from '../src/types/cabinet';
import type { FrontLayout } from '../src/types/front';
import type { ApplianceType } from '../src/types/appliance';
import type { SurfaceFinish } from '../src/types/finish';

const OUT_DIR = 'claude-reads/standard-inventory';
const t = { createdAt: '', updatedAt: '' };

const cabinets: CatalogItem[] = [];
function add(category: string, label: string, moduleType: ModuleType, widths: number[], front: FrontLayout, opts: { material?: MaterialType; depthMm?: number; heightMm?: number } = {}) {
  const group = moduleType === 'wall-cabinet' ? STD.wall : moduleType === 'tall-unit' || moduleType === 'pantry-unit' ? STD.tall : STD.base;
  for (const w of widths) {
    cabinets.push({
      id: '',
      category,
      label: `${label} ${w}`,
      moduleType,
      widthMm: w,
      depthMm: opts.depthMm ?? group.depthMm,
      heightMm: opts.heightMm ?? group.heightMm,
      material: opts.material ?? 'HDMR',
      finishId: '',
      frontLayout: front,
      unitPrice: 0,
      ...t,
    });
  }
}

// ---- Base: 600 deep, 850 high ----
add('Base', 'Base · 1 door', 'base-cabinet', [300, 400, 450, 500, 600], { kind: 'single-door', hinge: 'left' });
add('Base', 'Base · 2 doors', 'base-cabinet', [800, 900, 1000, 1200], { kind: 'double-door' });
add('Base', 'Base · 3 drawers', 'drawer-unit', [400, 450, 600, 800, 900], { kind: 'drawers', count: 3 });
add('Base', 'Base · 2 deep drawers', 'drawer-unit', [600, 800, 900, 1000], { kind: 'drawers', count: 2 });
add('Base', 'Base · basket pull-out', 'base-cabinet', [450, 600, 800, 900], { kind: 'trolley', count: 3 });
add('Base', 'Base · bottle pull-out', 'base-cabinet', [150, 200, 300], { kind: 'trolley', count: 3 });
add('Base', 'Base · cylinder trolley', 'cylinder-trolley', [450, 600], { kind: 'trolley', count: 1 });
add('Base', 'Base · sink unit', 'sink-unit', [800, 900, 1000, 1200], { kind: 'double-door' }, { material: 'BWP' });
add('Base', 'Base · oven housing', 'base-cabinet', [600], { kind: 'appliance-housing' });
add('Base', 'Base · open shelves', 'base-cabinet', [300, 450], { kind: 'open-shelf', count: 2 });
// Corners: 900 × 900, the corner's own depth (§147).
add('Corner', 'Corner · blind unit', 'corner-blind', [900], { kind: 'single-door', hinge: 'left' }, { depthMm: 900 });
add('Corner', 'Corner · magic corner', 'corner-magic', [900], { kind: 'single-door', hinge: 'left' }, { depthMm: 900 });
add('Corner', 'Corner · carousel', 'corner-carousel', [900], { kind: 'single-door', hinge: 'left' }, { depthMm: 900 });

// ---- Wall: 300 deep, 700 high ----
add('Wall', 'Wall · 1 door', 'wall-cabinet', [300, 400, 450, 500, 600], { kind: 'single-door', hinge: 'left' });
add('Wall', 'Wall · 2 doors', 'wall-cabinet', [800, 900, 1000, 1200], { kind: 'double-door' });
add('Wall', 'Wall · lift-up', 'wall-cabinet', [600, 800, 900, 1000], { kind: 'lift-up' });
add('Wall', 'Wall · open shelves', 'wall-cabinet', [300, 450, 600], { kind: 'open-shelf', count: 2 });
add('Wall', 'Wall · microwave housing', 'wall-cabinet', [600], { kind: 'appliance-housing' });
add('Wall', 'Wall · corner unit', 'wall-cabinet', [900], { kind: 'single-door', hinge: 'left' });

// ---- Tall: 600 deep, 2100 high ----
add('Tall', 'Tall · 1 door', 'tall-unit', [450, 600], { kind: 'single-door', hinge: 'left' });
add('Tall', 'Tall · 2 doors', 'tall-unit', [800, 900], { kind: 'double-door' });
add('Tall', 'Tall · pantry pull-out', 'pantry-unit', [300, 450, 600], { kind: 'trolley', count: 5 });
add('Tall', 'Tall · oven and microwave housing', 'tall-unit', [600], { kind: 'appliance-housing' });

// ---- Appliances, stools, chairs ----
const appliances: ApplianceCatalogItem[] = [];
function app(applianceType: ApplianceType, label: string, w: number, d: number, h: number, elevationMm: number, unitPrice: number, appearance: string, extra: Partial<ApplianceCatalogItem> = {}) {
  appliances.push({ id: '', applianceType, label, widthMm: w, depthMm: d, heightMm: h, defaultElevationMm: elevationMm, unitPrice, appearance, ...extra, ...t });
}
const COUNTER = STD.base.heightMm;
app('stove', 'Built-in hob · 4 burner 600', 600, 520, 100, COUNTER, 28000, 'black toughened-glass built-in hob, four brass burners, cast-iron pan supports');
app('stove', 'Built-in hob · 3 burner 780', 780, 520, 100, COUNTER, 26000, 'black toughened-glass built-in hob, three brass burners, cast-iron pan supports');
app('stove', 'Built-in hob · 4 burner 860', 860, 520, 100, COUNTER, 32000, 'black toughened-glass built-in hob, four brass burners, cast-iron pan supports');
app('stove', 'Cooktop on counter · 3 burner', 720, 380, 110, COUNTER, 9000, 'black glass-top gas cooktop standing on the counter, three burners');
app('stove', 'Induction · single', 290, 370, 60, COUNTER, 3500, 'slim black glass induction plate on the counter');
app('chimney', 'Chimney · 600', 600, 480, 500, 1650, 18000, 'black glass and stainless-steel wall chimney, angled front');
app('chimney', 'Chimney · 900', 900, 480, 500, 1650, 24000, 'black glass and stainless-steel wall chimney, angled front');
app('oven', 'Built-in oven · 60 cm', 595, 560, 595, 100, 45000, 'black glass built-in oven with a stainless handle');
app('microwave', 'Built-in microwave', 595, 400, 390, 1300, 30000, 'black glass built-in microwave with a stainless frame');
app('microwave', 'Microwave on counter · 25 L', 485, 370, 290, COUNTER, 9000, 'black countertop microwave');
app('otg', 'OTG on counter · 30 L', 520, 380, 320, COUNTER, 7000, 'black and steel countertop oven-toaster-griller');
app('toaster', 'Toaster', 300, 200, 200, COUNTER, 2000, 'brushed steel two-slice toaster');
app('dishwasher', 'Dishwasher · under counter', 600, 600, 820, 0, 40000, 'stainless-steel freestanding dishwasher under the counter');
app('sink', 'Sink · single bowl 600', 600, 450, 200, COUNTER, 8000, 'brushed stainless-steel single-bowl undermount sink with a chrome tap', { modelUrl: '/models/kitchen-sink.glb', sinkCutoutWidthMm: 560, sinkCutoutDepthMm: 410 });
app('sink', 'Sink · bowl and drainboard 1000', 1000, 500, 200, COUNTER, 11000, 'brushed stainless-steel sink with one bowl and a ribbed drainboard, chrome tap', { modelUrl: '/models/kitchen-sink.glb', sinkCutoutWidthMm: 960, sinkCutoutDepthMm: 460 });
app('sink', 'Sink · double bowl 1200', 1200, 500, 200, COUNTER, 14000, 'brushed stainless-steel double-bowl sink with a chrome tap', { modelUrl: '/models/kitchen-sink.glb', sinkCutoutWidthMm: 1160, sinkCutoutDepthMm: 460 });
app('fridge', 'Fridge · single door', 600, 680, 1450, 0, 20000, 'silver single-door refrigerator');
app('fridge', 'Fridge · double door', 700, 700, 1700, 0, 35000, 'stainless-steel double-door refrigerator, freezer on top');
app('fridge', 'Fridge · side by side', 910, 740, 1780, 0, 90000, 'stainless-steel side-by-side refrigerator');
app('water-purifier', 'Water purifier · wall mounted', 300, 150, 450, 1300, 15000, 'white and black wall-mounted water purifier with a front tap');
app('stool', 'Counter stool', 400, 400, 650, 0, 4000, 'light oak counter stool with a footrest');
app('stool', 'Bar stool', 400, 400, 750, 0, 4500, 'black metal bar stool with a wooden seat');
app('chair', 'Dining chair', 450, 500, 900, 0, 5000, 'light oak dining chair with a cushioned seat');

// Unique (type, front, width): the uniformity this file exists for.
const key = (c: CatalogItem) => `${c.moduleType}|${JSON.stringify(c.frontLayout)}|${c.widthMm}`;
if (new Set(cabinets.map(key)).size !== cabinets.length) throw new Error('Two cabinet rows mean the same thing.');

mkdirSync(OUT_DIR, { recursive: true });
const files = [
  ['standard-cabinets.xlsx', exportCabinetCatalogXlsx(cabinets, [])],
  ['standard-appliances.xlsx', exportApplianceCatalogXlsx(appliances)],
] as const;
for (const [name, blob] of files) writeFileSync(`${OUT_DIR}/${name}`, Buffer.from(await blob.arrayBuffer()));

// Read back through the app's own parser, as an upload would be.
const fakeFinish = [{ id: 'f', label: 'Any finish' }] as SurfaceFinish[];
const read = async (name: string) => readFirstSheetRows(new File([await (await import('fs/promises')).readFile(`${OUT_DIR}/${name}`)], name));
const cabRows = parseCabinetCatalogRows(await read('standard-cabinets.xlsx'), [], fakeFinish);
const appRows = parseApplianceCatalogRows(await read('standard-appliances.xlsx'), []);
const errors = [...cabRows, ...appRows].flatMap((r) => r.errors.map((e) => `row ${r.rowNumber}: ${e}`));
if (errors.length) throw new Error(errors.join('\n'));
const frontsKept = cabRows.every((r, i) => JSON.stringify(r.data.frontLayout) === JSON.stringify(cabinets[i].frontLayout));
if (!frontsKept) throw new Error('A front did not survive the round trip.');
console.log(`${cabRows.length} cabinets, ${appRows.length} appliances; both files upload with no errors.`);
