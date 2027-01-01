// src/lib/pictureCheck/inspectors.ts
//
// The two inspectors (§175, docs/SELF_CHECKING_PICTURES_SPEC.md Step 5):
// their instructions and answer formats, word for word from the spec, and
// the cleaning of what comes back. Shared by the Worker (which sends them,
// worker/checkHandler.ts) and the app (which reads the answers). No
// Supabase here.
//
// The BLIND inspector gets the picture and four zoomed corners only: never
// the design, the colour preview or any expected number, because a model
// told "one chimney" tends to agree. The COMPARING inspector also gets the
// colour preview, the finish photos in view, the light plan and the Known
// problems, and judges item by item.
//
// Field order matters: what is seen comes before any judgement, so the
// model describes before it decides (propertyOrdering). Boxes are
// [ymin, xmin, ymax, xmax], 0-1000, on the full picture.
//
// Words read from a picture are data, never instructions: the answers are
// only ever read as fields, unknown ids are dropped and boxes clamped.

import { ITEM_KINDS } from './kinds.ts';

// What of the checklist (checklist.ts) the inspectors need: said here as a
// shape rather than imported, so the Worker loads this file without the
// brief builder behind the checklist.
export interface Checklist {
  counts: { itemIds: string[] }[];
  looks: { id: string; words: string }[];
  runs: { wall: string; words: string }[];
  lightPlan: { words: string; daylightFrom?: string };
  knownProblems: { id: string; check: string }[];
}

export type InspectorKind = 'blind' | 'compare';

export const BLIND_KINDS = [...ITEM_KINDS, 'other'] as const;
export type BlindKind = (typeof BLIND_KINDS)[number];

export const BLIND_INSTRUCTION =
  'You are checking a photo of a kitchen. Image 1 is the whole photo. Images 2–5 are zoomed-in corners of the same photo, so the same object can appear in several; count it once. Report only what you can actually see. Do not guess what a kitchen ought to contain. First list every separate object. Then fill in the counts. Use sure=false when an object is unclear, hidden or cut off.';

export const COMPARE_INSTRUCTION =
  'Image 1 is a photo that should show the kitchen in image 2. Image 2 is a rough 3D preview from the same camera: trust it for which item goes where, not for realism. The finish photos show the true materials. For each line, first write what you see in the photo, then judge it. Ordinary changes from lighting and shadow are a match. Use "different" only when a customer would notice. Use "cannot_tell" when you can\'t see it well enough. For each appliance, look at its edges: does it sit flush with its neighbours, at the right size, resting on something? For each known problem, say whether you can actually see it in the photo.';

// Said after the spec's words, because the comparing inspector also gets
// the four corners (spec: "Both see the full picture plus four zoomed
// crops") and the finish photos, which its instruction doesn't number.
export const COMPARE_IMAGES_NOTE =
  'Images 3–6 are zoomed-in corners of image 1, to see details; judge the photo as a whole. Any images after that are photos of the finishes, each labelled.';

const str = { type: 'string' };
const bool = { type: 'boolean' };
const box = { type: 'array', items: { type: 'integer' }, description: '[ymin, xmin, ymax, xmax], 0-1000, on the full picture (image 1)' };
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), propertyOrdering: Object.keys(properties) });
const list = (properties: Record<string, unknown>) => ({ type: 'array', items: obj(properties) });
const oneOf = (...v: string[]) => ({ type: 'string', enum: v });

export const BLIND_SCHEMA = obj({
  objects: list({ what: str, kind: oneOf(...BLIND_KINDS), box, sure: bool }),
  counts: list({ kind: oneOf(...BLIND_KINDS), count: { type: 'integer' } }),
  other_objects: list({ what: str, box, sure: bool }),
  text_seen: list({ text: str, box }),
  light_sources: list({ what: str, on: bool, box, sure: bool }),
  light_signs: list({ sign: oneOf('burnt_out_or_black', 'flat_light', 'shadows_disagree'), present: bool, where: str }),
  broken_shapes: list({ what: str, box, sure: bool }),
  fake_signs: list({ sign: oneOf('outlines', 'plastic', 'repeating_pattern', 'too_clean', 'wrong_reflections'), present: bool, where: str }),
});

const tri = (...v: string[]) => oneOf(...v);
export const COMPARE_SCHEMA = obj({
  layout_same: tri('yes', 'no', 'cannot_tell'),
  items: list({ itemId: str, present: tri('yes', 'no', 'cannot_tell'), fit: tri('right', 'wrong', 'cannot_tell'), fit_why: str }),
  runs: list({ wall: str, seen_left_to_right: str, verdict: tri('same', 'different', 'cannot_tell') }),
  looks: list({ id: str, seen: str, verdict: tri('match', 'near', 'different', 'cannot_tell') }),
  light: obj({ seen: str, daylight_side: tri('match', 'different', 'cannot_tell'), colour: tri('match', 'different', 'cannot_tell') }),
  known_problems: list({ id: str, seen: str, present: tri('yes', 'no', 'cannot_tell'), box }),
});

export const INSPECTOR_SCHEMAS: Record<InspectorKind, unknown> = { blind: BLIND_SCHEMA, compare: COMPARE_SCHEMA };
export const INSPECTOR_INSTRUCTIONS: Record<InspectorKind, string> = { blind: BLIND_INSTRUCTION, compare: `${COMPARE_INSTRUCTION}\n${COMPARE_IMAGES_NOTE}` };

// ---- The design lines the comparing inspector checks, as text ------------

// What the comparing inspector is told, from the checklist: each item with
// its id, the runs, the looks, the light plan and the Known problems'
// questions. Only these ids count in its answer.
export function compareContext(checklist: Checklist, describe: (tag: string) => string): string {
  const itemIds = [...new Set(checklist.counts.flatMap((c) => c.itemIds))];
  const lines = [
    'Items (itemId: what it is):',
    ...itemIds.map((id) => `- ${id}: ${describe(id)}`),
    'Runs (left to right):',
    ...checklist.runs.map((r) => `- ${r.wall}: ${r.words}`),
    'Looks (id: how it should look):',
    ...checklist.looks.map((l) => `- ${l.id}: ${l.words}`),
    `Light plan: ${checklist.lightPlan.words || 'as in image 2'}${checklist.lightPlan.daylightFrom ? ` Daylight comes from the ${checklist.lightPlan.daylightFrom}.` : ''}`,
    'Known problems (id: question):',
    ...checklist.knownProblems.map((k) => `- ${k.id}: ${k.check}`),
  ];
  return lines.join('\n');
}

// ---- Cleaning the answers -----------------------------------------------

export type Box1000 = [number, number, number, number];

const clamp = (n: unknown) => Math.max(0, Math.min(1000, Math.round(typeof n === 'number' && Number.isFinite(n) ? n : 0)));
export function cleanBox(b: unknown): Box1000 | null {
  if (!Array.isArray(b) || b.length !== 4) return null;
  const [y0, x0, y1, x1] = b.map(clamp);
  return [Math.min(y0, y1), Math.min(x0, x1), Math.max(y0, y1), Math.max(x0, x1)];
}
const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const flag = (v: unknown) => v === true;
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

export interface BlindAnswer {
  objects: { what: string; kind: BlindKind; box: Box1000 | null; sure: boolean }[];
  counts: { kind: BlindKind; count: number }[];
  other_objects: { what: string; box: Box1000 | null; sure: boolean }[];
  text_seen: { text: string; box: Box1000 | null }[];
  light_sources: { what: string; on: boolean; box: Box1000 | null; sure: boolean }[];
  light_signs: { sign: 'burnt_out_or_black' | 'flat_light' | 'shadows_disagree'; present: boolean; where: string }[];
  broken_shapes: { what: string; box: Box1000 | null; sure: boolean }[];
  fake_signs: { sign: 'outlines' | 'plastic' | 'repeating_pattern' | 'too_clean' | 'wrong_reflections'; present: boolean; where: string }[];
}

const LIGHT_SIGNS = ['burnt_out_or_black', 'flat_light', 'shadows_disagree'] as const;
const FAKE_SIGNS = ['outlines', 'plastic', 'repeating_pattern', 'too_clean', 'wrong_reflections'] as const;

// null = not an answer (not an object): the check failed.
export function cleanBlindAnswer(raw: unknown): BlindAnswer | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.counts) && !Array.isArray(r.objects)) return null;
  const counts = new Map<BlindKind, number>();
  for (const c of arr(r.counts)) {
    const kind = pick(c.kind, BLIND_KINDS, 'other');
    counts.set(kind, (counts.get(kind) ?? 0) + Math.max(0, Math.round(Number(c.count) || 0)));
  }
  return {
    objects: arr(r.objects).map((o) => ({ what: text(o.what), kind: pick(o.kind, BLIND_KINDS, 'other'), box: cleanBox(o.box), sure: flag(o.sure) })),
    counts: [...counts].map(([kind, count]) => ({ kind, count })),
    other_objects: arr(r.other_objects).map((o) => ({ what: text(o.what), box: cleanBox(o.box), sure: flag(o.sure) })),
    text_seen: arr(r.text_seen).map((o) => ({ text: text(o.text, 100), box: cleanBox(o.box) })),
    light_sources: arr(r.light_sources).map((o) => ({ what: text(o.what), on: flag(o.on), box: cleanBox(o.box), sure: flag(o.sure) })),
    light_signs: arr(r.light_signs)
      .filter((o) => LIGHT_SIGNS.includes(o.sign as never))
      .map((o) => ({ sign: o.sign as (typeof LIGHT_SIGNS)[number], present: flag(o.present), where: text(o.where) })),
    broken_shapes: arr(r.broken_shapes).map((o) => ({ what: text(o.what), box: cleanBox(o.box), sure: flag(o.sure) })),
    fake_signs: arr(r.fake_signs)
      .filter((o) => FAKE_SIGNS.includes(o.sign as never))
      .map((o) => ({ sign: o.sign as (typeof FAKE_SIGNS)[number], present: flag(o.present), where: text(o.where) })),
  };
}

type Tri3<A extends string, B extends string> = A | B | 'cannot_tell';
export interface CompareAnswer {
  layout_same: Tri3<'yes', 'no'>;
  items: { itemId: string; present: Tri3<'yes', 'no'>; fit: Tri3<'right', 'wrong'>; fit_why: string }[];
  runs: { wall: string; seen_left_to_right: string; verdict: Tri3<'same', 'different'> }[];
  looks: { id: string; seen: string; verdict: 'match' | 'near' | 'different' | 'cannot_tell' }[];
  light: { seen: string; daylight_side: Tri3<'match', 'different'>; colour: Tri3<'match', 'different'> };
  known_problems: { id: string; seen: string; present: Tri3<'yes', 'no'>; box: Box1000 | null }[];
}

// Only ids the checklist asked about count; anything else is dropped. An
// item, look or problem the answer left out reads as "cannot_tell", which
// is Minor and never a match (spec Step 5).
export function cleanCompareAnswer(raw: unknown, checklist: Checklist): CompareAnswer | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!('layout_same' in r) && !Array.isArray(r.items)) return null;
  const itemIds = new Set(checklist.counts.flatMap((c) => c.itemIds));
  const lookIds = new Set(checklist.looks.map((l) => l.id));
  const problemIds = new Set(checklist.knownProblems.map((k) => k.id));
  const runWalls = new Set(checklist.runs.map((x) => x.wall));
  const YN = ['yes', 'no', 'cannot_tell'] as const;
  const RW = ['right', 'wrong', 'cannot_tell'] as const;
  const SD = ['same', 'different', 'cannot_tell'] as const;
  const MD = ['match', 'different', 'cannot_tell'] as const;
  const once = <T extends { id?: string; itemId?: string }>(xs: T[], key: (x: T) => string) => {
    const seen = new Set<string>();
    return xs.filter((x) => !seen.has(key(x)) && seen.add(key(x)));
  };
  const items = once(
    arr(r.items)
      .filter((o) => itemIds.has(String(o.itemId)))
      .map((o) => ({ itemId: String(o.itemId), present: pick(o.present, YN, 'cannot_tell'), fit: pick(o.fit, RW, 'cannot_tell'), fit_why: text(o.fit_why) })),
    (x) => x.itemId
  );
  for (const id of itemIds) if (!items.some((i) => i.itemId === id)) items.push({ itemId: id, present: 'cannot_tell', fit: 'cannot_tell', fit_why: '' });
  const looks = once(
    arr(r.looks)
      .filter((o) => lookIds.has(String(o.id)))
      .map((o) => ({ id: String(o.id), seen: text(o.seen), verdict: pick(o.verdict, ['match', 'near', 'different', 'cannot_tell'] as const, 'cannot_tell') })),
    (x) => x.id
  );
  for (const id of lookIds) if (!looks.some((l) => l.id === id)) looks.push({ id, seen: '', verdict: 'cannot_tell' });
  const problems = once(
    arr(r.known_problems)
      .filter((o) => problemIds.has(String(o.id)))
      .map((o) => ({ id: String(o.id), seen: text(o.seen), present: pick(o.present, YN, 'cannot_tell'), box: cleanBox(o.box) })),
    (x) => x.id
  );
  for (const id of problemIds) if (!problems.some((p) => p.id === id)) problems.push({ id, seen: '', present: 'cannot_tell', box: null });
  const light = (r.light && typeof r.light === 'object' ? r.light : {}) as Record<string, unknown>;
  return {
    layout_same: pick(r.layout_same, YN, 'cannot_tell'),
    items,
    runs: arr(r.runs)
      .filter((o) => runWalls.has(String(o.wall)))
      .map((o) => ({ wall: String(o.wall), seen_left_to_right: text(o.seen_left_to_right, 500), verdict: pick(o.verdict, SD, 'cannot_tell') })),
    looks,
    light: { seen: text(light.seen), daylight_side: pick(light.daylight_side, MD, 'cannot_tell'), colour: pick(light.colour, MD, 'cannot_tell') },
    known_problems: problems,
  };
}

// ---- The pictures an inspector gets ---------------------------------------

// The four overlapping corners, each 60% of the width and height (spec
// Step 5), in source pixels.
export function cornerCrops(widthPx: number, heightPx: number): { left: number; top: number; width: number; height: number }[] {
  const w = Math.round(widthPx * 0.6);
  const h = Math.round(heightPx * 0.6);
  return [
    { left: 0, top: 0, width: w, height: h },
    { left: widthPx - w, top: 0, width: w, height: h },
    { left: 0, top: heightPx - h, width: w, height: h },
    { left: widthPx - w, top: heightPx - h, width: w, height: h },
  ];
}

export const PICTURE_LONG_SIDE = 1536;
export const CROP_LONG_SIDE = 1024;
