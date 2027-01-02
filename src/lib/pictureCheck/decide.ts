// src/lib/pictureCheck/decide.ts
//
// The decision (§176, docs/SELF_CHECKING_PICTURES_SPEC.md Step 6): plain
// code, no AI, holding all of the spec's section 4, so the same two answers
// always lead to the same faults and the same next action.
//
//   judgePicture   the two answers + checklist + item map → a Verdict:
//                  faults (4.1), looks fake (4.2), layout wrong (4.3),
//                  missing/extra (4.5), appliance fit (4.8), windows and
//                  doors (4.9), lighting (4.10)
//   turn1 / turn2Items / turn2Light   what to do next (4.6)
//   betterWhole / judgeRelight / judgePatch   which picture to keep (4.7)
//
// Boxes are the inspectors' form, [ymin, xmin, ymax, xmax], 0-1000 on the
// full picture; the item map's box1000 is the same form. A fault carries
// the boxes that locate it, which are also what Step 8 grows into a mask.
//
// The design is the answer key: the checklist and the item map say what
// should be where, the answers say what was seen. Nothing here trusts an
// inspector's "match" over a number it contradicts (the blind inspector
// counting a pendant the design doesn't have is an extra pendant, even when
// the comparing inspector says the light matches: Step 5's real run).

import type { BlindAnswer, Box1000, CompareAnswer } from './inspectors';
import type { Checklist, ItemKind } from './checklist';
import type { ItemMapSummary } from './itemMap';

// ---- Faults ---------------------------------------------------------------

export type FaultCategory =
  | 'missing' // a designed item isn't there
  | 'extra' // an item, object or light the design doesn't have
  | 'text' // letters, numbers, labels
  | 'fit' // an appliance of the wrong size, off its partner, floating...
  | 'opening' // a window or door of the wrong size, shape or position
  | 'look' // a different colour or material
  | 'run' // a cabinet run with a unit added, missing or swapped
  | 'moved' // another anchor (a tall unit) in a different place
  | 'known' // one of the owner's Known problems
  | 'broken' // a bent, melted or impossible shape
  | 'light' // the lighting (4.10); never an "item fault"
  | 'unsure'; // an inspector couldn't tell: always Minor

export interface Fault {
  // Stable across checks of different pictures of the same design, so a
  // fault can be recognised as still there (or gone) after a repair.
  key: string;
  severity: 'must' | 'minor';
  category: FaultCategory;
  words: string; // plain words for the business (Step 7)
  itemIds: string[]; // item-map tags
  boxes: Box1000[]; // where it is; empty = nowhere in particular
  // For Step 8's mask: the item's pixels, the inspector's box, or both,
  // grown by this share of the picture's width.
  mask: 'item' | 'item+box' | 'box' | 'none';
  grow: number;
  // Order of importance (4.6): 1 missing/extra/text, 2 appliance fit,
  // 3 window or door, 4 colour/material or cabinet run, 5 everything else.
  rank: 1 | 2 | 3 | 4 | 5;
}

export type LightSign = 'designed_light_off' | 'extra_light' | 'daylight_side' | 'burnt_out_or_black' | 'flat_light' | 'shadows_disagree' | 'light_colour';
const STRONG_LIGHT: LightSign[] = ['designed_light_off', 'extra_light'];

export interface Verdict {
  // false = an answer was missing or unreadable: "Not checked". Such a
  // picture never beats a checked one (4.7).
  checked: boolean;
  layoutWrong: boolean;
  looksFake: boolean;
  lightingWrong: boolean;
  fakeSigns: BlindAnswer['fake_signs'][number]['sign'][];
  lightSigns: LightSign[];
  faults: Fault[];
  // How many design lines were checked ("24 things checked", Step 7).
  checkedThings: number;
  // §177: why it wasn't checked (an inspector's error), for the job record.
  why?: string;
}

// ---- Thresholds (the spec's numbers) --------------------------------------

export const MOVED_CENTRE_SHARE = 0.08; // 4.3: of the picture's width
export const FIT_SIZE_SHARE = 0.25; // 4.8
export const PAIR_OFFSET_SHARE = 0.15; // 4.8: of the lower item's width
export const OPENING_SHARE = 0.15; // 4.9
export const REDO_AREA_SHARE = 0.4; // 4.6
export const MASK_GROW = { item: 0.02, box: 0.03 } as const; // Step 8
// A light seen within this of a designed light or window is that light:
// glow spreads past the fitting's own pixels.
const LIGHT_NEAR = 20;

// ---- Small geometry, in 0-1000 ----------------------------------------------

const centre = (b: Box1000) => ({ x: (b[1] + b[3]) / 2, y: (b[0] + b[2]) / 2 });
const width = (b: Box1000) => b[3] - b[1];
const height = (b: Box1000) => b[2] - b[0];
const area = (b: Box1000) => Math.max(0, width(b)) * Math.max(0, height(b));
const grown = (b: Box1000, by: number): Box1000 => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
// Overlapping or touching.
const meets = (a: Box1000, b: Box1000) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const overlapShare = (a: Box1000, b: Box1000) => {
  const inter = area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  const union = area(a) + area(b) - inter;
  return union > 0 ? inter / union : 0;
};
const bounds = (bs: Box1000[]): Box1000 => [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];

// The share of the picture the boxes cover together, on a 100 × 100 grid.
export function coverage(boxes: Box1000[]): number {
  if (!boxes.length) return 0;
  const grid = new Uint8Array(100 * 100);
  for (const b of boxes) {
    for (let y = Math.floor(b[0] / 10); y < Math.min(100, Math.ceil(b[2] / 10)); y++) {
      for (let x = Math.floor(b[1] / 10); x < Math.min(100, Math.ceil(b[3] / 10)); x++) grid[y * 100 + x] = 1;
    }
  }
  return grid.reduce((s, v) => s + v, 0) / grid.length;
}

// ---- Words --------------------------------------------------------------

const KIND_WORDS: Record<ItemKind, string> = {
  chimney: 'chimney',
  hob: 'hob',
  sink: 'sink',
  tap: 'tap',
  fridge: 'fridge',
  oven: 'oven',
  microwave: 'microwave',
  dishwasher: 'dishwasher',
  water_purifier: 'water purifier',
  window: 'window',
  door: 'door',
  pendant: 'pendant light',
  stool: 'stool',
  island: 'island',
  tall_unit: 'tall unit',
};
const APPLIANCE_KINDS = new Set<ItemKind>(['chimney', 'hob', 'sink', 'fridge', 'oven', 'microwave', 'dishwasher', 'water_purifier', 'stool']);
const OPENING_KINDS = new Set<ItemKind>(['window', 'door']);
const ANCHOR_KINDS = new Set<ItemKind>(['hob', 'sink', 'fridge', 'chimney', 'tall_unit', 'window', 'door']);

// What the blind inspector lists under other_objects that is part of the
// room itself, not an added object: cabinets, shelves, surfaces, fittings
// and the counted kinds. Extra built-in units are caught by the cabinet
// runs and the counts instead, because the blind inspector can't know which
// cabinets were designed.
const BUILT_IN = /cabinet|cupboard|drawer|shel(f|ves)|shutter|tambour|counter|worktop|backsplash|splash|tile|wall|floor|ceiling|handle|knob|pull|plinth|skirting|cornice|trim|panel|door|window|view|greenery|tree|outside|light|lamp|fixture|bulb|strip|switch|socket|outlet|sink|tap|faucet|hob|stove|burner|chimney|hood|oven|microwave|fridge|refrigerator|dishwasher|purifier|stool|chair|pendant|beam|pillar|column/i;
const LIVING = /\b(person|man|woman|child|people|dog|cat|bird|animal|pet)\b/i;
const SWITCH_PLATE = /switch|socket|outlet/i;
const PROP_STOPWORDS = new Set(['a', 'an', 'the', 'with', 'small', 'wooden', 'folded', 'of', 'and']);
// Words an inspector uses for a styled prop that the prop list doesn't:
// the first live press called "a small potted herb" a "potted plant".
const PROP_SAME = new Map([
  ['plant', 'herb'],
  ['plants', 'herb'],
  ['basil', 'herb'],
  ['spoon', 'spoons'],
  ['utensils', 'utensil'],
  ['cloth', 'towel'],
  ['napkin', 'towel'],
  ['chopping', 'cutting'],
]);

// A styled prop: shares a real word with one of STYLED_PROPS
// ("potted herb plant" ↔ "a small potted herb").
function allowedProp(what: string, allowed: string[]): boolean {
  const words = new Set(
    what
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2 && !PROP_STOPWORDS.has(w))
      .map((w) => PROP_SAME.get(w) ?? w)
  );
  return allowed.some((p) =>
    p
      .toLowerCase()
      .split(/[^a-z]+/)
      .some((w) => w.length > 2 && !PROP_STOPWORDS.has(w) && (words.has(w) || words.has(`${w}s`) || words.has(w.replace(/s$/, ''))))
  );
}

// ---- Judging one picture ------------------------------------------------

export interface JudgeInput {
  checklist: Checklist;
  summary: ItemMapSummary;
  blind: BlindAnswer | null;
  compare: CompareAnswer | null;
  // A tag's name for the business ("Chimney"); defaults to its kind.
  describe?: (tag: string) => string;
}

export function judgePicture(input: JudgeInput): Verdict {
  const { checklist, summary, blind, compare } = input;
  if (!blind || !compare) {
    return { checked: false, layoutWrong: false, looksFake: false, lightingWrong: false, fakeSigns: [], lightSigns: [], faults: [], checkedThings: 0 };
  }
  const byTag = new Map(summary.items.map((i) => [i.tag, i]));
  const mapBox = (tag: string) => byTag.get(tag)?.box1000 ?? null;
  const isClear = (tag: string) => byTag.get(tag)?.visibility === 'clear';
  const kindOf = (tag: string) => checklist.counts.find((c) => c.itemIds.includes(tag))?.kind;
  const name = (tag: string, kind = kindOf(tag)) => input.describe?.(tag) ?? (kind ? KIND_WORDS[kind] : 'item');
  // Picture width per picture height, for distances: 0-1000 on each axis
  // aren't the same length.
  const aspect = summary.heightPx / summary.widthPx;
  const dist = (a: Box1000, b: Box1000) => {
    const p = centre(a);
    const q = centre(b);
    return Math.hypot(p.x - q.x, (p.y - q.y) * aspect) / 1000;
  };

  const faults: Fault[] = [];
  const add = (f: Omit<Fault, 'grow' | 'mask'> & Partial<Pick<Fault, 'grow' | 'mask'>>) => {
    if (faults.some((x) => x.key === f.key)) return;
    const mask = f.mask ?? (f.boxes.length && f.itemIds.length ? 'item' : f.boxes.length ? 'box' : 'none');
    faults.push({ ...f, mask, grow: f.grow ?? (mask === 'box' ? MASK_GROW.box : MASK_GROW.item) });
  };
  const itemBoxes = (tags: string[]) => tags.map(mapBox).filter((b): b is Box1000 => !!b);
  const present = new Map(compare.items.map((i) => [i.itemId, i]));

  // The blind inspector's boxes of a kind, matched to the design's items of
  // that kind, nearest first. Unmatched boxes are left for "extra".
  const seenOf = (kind: ItemKind) => blind.objects.filter((o) => o.kind === kind && o.box) as { what: string; kind: ItemKind; box: Box1000; sure: boolean }[];
  const matched = new Map<string, Box1000>(); // tag → the blind box that is it
  const unmatched = new Map<ItemKind, { box: Box1000; sure: boolean }[]>();
  for (const c of checklist.counts) {
    if (c.kind === 'tap') continue; // the tap shares the sink's pixels
    const seen = seenOf(c.kind).map((o) => ({ box: o.box, sure: o.sure }));
    const tags = c.itemIds.filter((t) => mapBox(t));
    const pairs = tags.flatMap((t) => seen.map((s, i) => ({ t, i, d: dist(mapBox(t)!, s.box) }))).sort((a, b) => a.d - b.d);
    const usedTag = new Set<string>();
    const usedSeen = new Set<number>();
    for (const p of pairs) {
      if (usedTag.has(p.t) || usedSeen.has(p.i)) continue;
      usedTag.add(p.t);
      usedSeen.add(p.i);
      matched.set(p.t, seen[p.i].box);
    }
    unmatched.set(c.kind, seen.filter((_, i) => !usedSeen.has(i)));
  }

  // ---- 4.5 Missing and extra, by the counts.
  const blindCount = (kind: ItemKind) => blind.counts.find((c) => c.kind === kind)?.count ?? blind.objects.filter((o) => o.kind === kind).length;
  for (const c of checklist.counts) {
    const n = blindCount(c.kind);
    const low = n < c.min;
    for (const tag of c.itemIds) {
      const p = present.get(tag)?.present;
      if (!isClear(tag)) continue;
      const w = name(tag, c.kind);
      if (low && p === 'no') {
        add({ key: `missing:${c.kind}:${tag}`, severity: 'must', category: 'missing', words: `The ${w} is missing.`, itemIds: [tag], boxes: itemBoxes([tag]), rank: 1 });
      } else if (low || p === 'no' || p === 'cannot_tell') {
        add({ key: `unsure:${c.kind}:${tag}`, severity: 'minor', category: 'unsure', words: `Couldn’t tell: is the ${w} there?`, itemIds: [tag], boxes: itemBoxes([tag]), rank: 5 });
      }
    }
    if (n > c.max) {
      const spare = unmatched.get(c.kind) ?? [];
      // Must-fix only when the inspector was sure of more than the design has.
      const sure = seenOf(c.kind).filter((o) => o.sure).length > c.max;
      for (let i = 0; i < n - c.max; i++) {
        const box = spare[i]?.box;
        add({
          key: `extra:${c.kind}:${i}`,
          severity: sure ? 'must' : 'minor',
          category: sure ? 'extra' : 'unsure',
          words: sure ? `There’s an extra ${KIND_WORDS[c.kind]}.` : `Couldn’t tell: is there an extra ${KIND_WORDS[c.kind]}?`,
          itemIds: [],
          boxes: box ? [box] : [],
          rank: sure ? 1 : 5,
        });
      }
    }
  }

  // ---- 4.1 Other objects: anything added, by the style.
  let switchPlates = 0;
  blind.other_objects.forEach((o) => {
    if (SWITCH_PLATE.test(o.what)) switchPlates++;
    const living = LIVING.test(o.what);
    if (!living && (BUILT_IN.test(o.what) || allowedProp(o.what, checklist.allowedExtras))) return;
    const what = o.what.trim() || 'an object';
    add({
      key: `extra:other:${what.toLowerCase()}`,
      severity: o.sure ? 'must' : 'minor',
      category: o.sure ? 'extra' : 'unsure',
      words: o.sure ? `There’s an extra object: ${what}.` : `Couldn’t tell: is there an extra ${what}?`,
      itemIds: [],
      boxes: o.box ? [o.box] : [],
      rank: o.sure ? 1 : 5,
    });
  });
  if (switchPlates > 2) add({ key: 'switch-plates', severity: 'minor', category: 'look', words: `There are ${switchPlates} switch plates; 2 plain ones are allowed.`, itemIds: [], boxes: [], rank: 5 });

  // ---- Text: always a fault.
  for (const t of blind.text_seen) {
    add({ key: `text:${t.text.trim().toLowerCase()}`, severity: 'must', category: 'text', words: `There’s writing in the picture: “${t.text.trim()}”.`, itemIds: [], boxes: t.box ? [t.box] : [], rank: 1 });
  }

  // ---- 4.3 Layout: the anchors, against the item map.
  const anchors = checklist.anchors.filter((a) => ANCHOR_KINDS.has(a.kind));
  const moved: typeof anchors = [];
  for (const a of anchors) {
    const seen = matched.get(a.itemId);
    if (!seen) continue; // no box of its kind: missing (4.5), not moved
    const ratio = area(seen) / Math.max(1, area(a.box));
    if (dist(seen, a.box) > MOVED_CENTRE_SHARE || ratio < 0.5 || ratio > 2) moved.push(a);
  }
  const layoutWrong = anchors.length ? moved.length >= 2 || (anchors.length === 1 && moved.length === 1) : compare.layout_same === 'no';
  if (!anchors.length && compare.layout_same === 'cannot_tell') add({ key: 'unsure:layout', severity: 'minor', category: 'unsure', words: 'Couldn’t tell: is the layout the same?', itemIds: [], boxes: [], rank: 5 });
  for (const a of moved) {
    const opening = OPENING_KINDS.has(a.kind);
    const appliance = APPLIANCE_KINDS.has(a.kind);
    const seen = matched.get(a.itemId)!;
    add({
      key: `${opening ? 'opening' : 'fit'}:${a.itemId}`,
      severity: 'must',
      category: opening ? 'opening' : appliance ? 'fit' : 'moved',
      words: `The ${name(a.itemId, a.kind)} is in a different place from the design.`,
      itemIds: [a.itemId],
      boxes: [a.box, seen],
      mask: 'item+box',
      rank: opening ? 3 : appliance ? 2 : 5,
    });
  }

  // ---- 4.8 Appliance fit, for the clearly visible ones.
  for (const c of checklist.counts) {
    if (!APPLIANCE_KINDS.has(c.kind)) continue;
    for (const tag of c.itemIds) {
      const design = mapBox(tag);
      const seen = matched.get(tag);
      if (!isClear(tag) || !design || !seen) continue;
      const off = (a: number, b: number) => Math.abs(a - b) / Math.max(1, b) > FIT_SIZE_SHARE;
      if (off(width(seen), width(design)) || off(height(seen), height(design))) {
        add({ key: `fit:${tag}`, severity: 'must', category: 'fit', words: `The ${name(tag, c.kind)} is a different size from the design.`, itemIds: [tag], boxes: [design, seen], mask: 'item+box', rank: 2 });
      }
    }
  }
  // Paired items: compare the sideways gap with the ITEM MAP's, never with
  // "perfectly centred", so an angled camera isn't a fault.
  for (const p of checklist.pairs) {
    const [du, dl, su, sl] = [mapBox(p.upperId), mapBox(p.lowerId), matched.get(p.upperId), matched.get(p.lowerId)];
    if (!du || !dl || !su || !sl || !isClear(p.upperId) || !isClear(p.lowerId)) continue;
    const drift = Math.abs(centre(su).x - centre(sl).x - (centre(du).x - centre(dl).x));
    if (drift > PAIR_OFFSET_SHARE * width(dl)) {
      add({
        key: `fit:${p.upperId}`,
        severity: 'must',
        category: 'fit',
        words: `The ${name(p.upperId)} isn’t lined up with the ${name(p.lowerId)} as in the design.`,
        itemIds: [p.upperId],
        boxes: [du, su],
        mask: 'item+box',
        rank: 2,
      });
    }
  }

  // ---- 4.9 Windows and doors: clearly visible ones by their edges; those
  // cut off by the picture's edge by the comparing inspector.
  for (const c of checklist.counts) {
    if (!OPENING_KINDS.has(c.kind)) continue;
    for (const tag of c.itemIds) {
      const design = mapBox(tag);
      const seen = matched.get(tag);
      if (!isClear(tag) || !design || !seen) continue;
      const w = width(design) * OPENING_SHARE;
      const h = height(design) * OPENING_SHARE;
      const off =
        Math.abs(width(seen) - width(design)) > w ||
        Math.abs(height(seen) - height(design)) > h ||
        Math.abs(seen[1] - design[1]) > w ||
        Math.abs(seen[3] - design[3]) > w ||
        Math.abs(seen[0] - design[0]) > h ||
        Math.abs(seen[2] - design[2]) > h;
      if (off) {
        add({ key: `opening:${tag}`, severity: 'must', category: 'opening', words: `The ${name(tag, c.kind)} is a different size or in a different place from the design.`, itemIds: [tag], boxes: [design, seen], mask: 'item+box', rank: 3 });
      }
    }
  }

  // The comparing inspector's own fit answers (floating, overlapping, a
  // gap, cut off; and windows cut off by the edge).
  for (const i of compare.items) {
    if (i.fit !== 'wrong' || i.present === 'no') continue;
    const kind = kindOf(i.itemId);
    if (kind && OPENING_KINDS.has(kind) && isClear(i.itemId) && matched.has(i.itemId)) continue; // measured above
    const opening = !!kind && OPENING_KINDS.has(kind);
    const seen = matched.get(i.itemId);
    add({
      key: `${opening ? 'opening' : 'fit'}:${i.itemId}`,
      severity: 'must',
      category: opening ? 'opening' : 'fit',
      words: `The ${name(i.itemId, kind)} doesn’t fit${i.fit_why ? `: ${i.fit_why.replace(/\.$/, '')}` : ''}.`,
      itemIds: [i.itemId],
      boxes: [...itemBoxes([i.itemId]), ...(seen ? [seen] : [])],
      mask: 'item+box',
      rank: opening ? 3 : 2,
    });
  }

  // ---- Looks and cabinet runs.
  for (const l of compare.looks) {
    const line = checklist.looks.find((x) => x.id === l.id);
    if (!line || l.verdict === 'match') continue;
    const [label, finish] = line.words.includes(': ') ? [line.words.slice(0, line.words.indexOf(': ')), line.words.slice(line.words.indexOf(': ') + 2)] : [line.words, 'the design'];
    const boxes = itemBoxes(line.itemIds);
    // What the inspector saw, so the line says what's wrong (a "near" on a
    // glass-door unit was "a slightly different shade" when the inspector
    // had written "a solid door rather than glass", 2 Jan 2027).
    const seen = l.seen.trim().replace(/\.$/, '');
    if (l.verdict === 'different') {
      add({ key: `look:${l.id}`, severity: line.severity, category: 'look', words: seen ? `${label}: ${seen} (the design: ${finish}).` : `${label}: not as in the design (${finish}).`, itemIds: line.itemIds, boxes, rank: line.severity === 'must' ? 4 : 5 });
    } else if (l.verdict === 'near') {
      add({ key: `look:${l.id}`, severity: 'minor', category: 'look', words: seen ? `${label}: close, but ${seen.charAt(0).toLowerCase()}${seen.slice(1)} (the design: ${finish}).` : `${label}: a slightly different shade from the design (${finish}).`, itemIds: line.itemIds, boxes, rank: 5 });
    } else {
      add({ key: `unsure:look:${l.id}`, severity: 'minor', category: 'unsure', words: `Couldn’t tell: ${label.toLowerCase()}.`, itemIds: line.itemIds, boxes, rank: 5 });
    }
  }
  for (const r of compare.runs) {
    const line = checklist.runs.find((x) => x.wall === r.wall);
    if (!line || r.verdict === 'same') continue;
    const boxes = itemBoxes(line.itemIds);
    if (r.verdict === 'different') add({ key: `run:${r.wall}`, severity: 'must', category: 'run', words: `The ${runWords(r.wall)} are different from the design.`, itemIds: line.itemIds, boxes, rank: 4 });
    else add({ key: `unsure:run:${r.wall}`, severity: 'minor', category: 'unsure', words: `Couldn’t tell: the ${runWords(r.wall)}.`, itemIds: line.itemIds, boxes, rank: 5 });
  }

  // ---- Bent, melted or impossible shapes: their own box, so they can be patched.
  for (const s of blind.broken_shapes) {
    const what = s.what.trim() || 'a shape';
    add({
      key: `broken:${what.toLowerCase()}`,
      severity: s.sure ? 'must' : 'minor',
      category: s.sure ? 'broken' : 'unsure',
      words: s.sure ? `A shape looks broken: ${what}.` : `Couldn’t tell: does ${what} look broken?`,
      itemIds: [],
      boxes: s.box ? [s.box] : [],
      rank: 5,
    });
  }

  // ---- 4.10 Lighting, against the light plan.
  const lightSigns: LightSign[] = [];
  const fixtures = summary.items.filter((i) => i.kind === 'fixture' && i.visibility !== 'out' && i.box1000);
  const openings = checklist.counts.filter((c) => OPENING_KINDS.has(c.kind)).flatMap((c) => itemBoxes(c.itemIds));
  const lit = blind.light_sources.filter((s) => s.on && s.box) as { what: string; box: Box1000; sure: boolean }[];
  for (const tag of checklist.lightPlan.onItemIds) {
    const b = mapBox(tag);
    if (!b || !isClear(tag)) continue;
    if (!lit.some((s) => meets(grown(b, LIGHT_NEAR), s.box))) {
      if (!lightSigns.includes('designed_light_off')) lightSigns.push('designed_light_off');
    }
  }
  lit.forEach((s, i) => {
    if (!s.sure) return;
    const known = [...fixtures.map((f) => f.box1000!), ...openings].some((b) => meets(grown(b, LIGHT_NEAR), s.box));
    if (known) return;
    if (!lightSigns.includes('extra_light')) lightSigns.push('extra_light');
    // An extra fixture is also an ordinary must-fix fault, patched first,
    // unless the counts already found it (an extra pendant).
    if (faults.some((f) => f.category === 'extra' && f.boxes.some((b) => overlapShare(b, s.box) > 0.3))) return;
    add({ key: `extra:light:${i}`, severity: 'must', category: 'extra', words: `There’s a light the design doesn’t have: ${s.what.trim() || 'a glowing light'}.`, itemIds: [], boxes: [s.box], rank: 1 });
  });
  if (compare.light.daylight_side === 'different') lightSigns.push('daylight_side');
  for (const s of blind.light_signs) if (s.present && !lightSigns.includes(s.sign)) lightSigns.push(s.sign);
  if (compare.light.colour === 'different') lightSigns.push('light_colour');

  // ---- Known problems: Lighting ones are fixed by a relight; the rest are
  // item faults. One the inspector can't place covers the whole picture, so
  // it can't be patched (which makes it a redo).
  let knownLight = false;
  for (const k of compare.known_problems) {
    const p = checklist.knownProblems.find((x) => x.id === k.id);
    if (!p) continue;
    if (k.present === 'yes') {
      const light = p.where === 'lighting';
      if (light && p.severity === 'must') knownLight = true;
      add({
        key: `known:${k.id}`,
        severity: p.severity,
        category: light ? 'light' : 'known',
        words: k.seen.trim() || p.check,
        itemIds: [],
        boxes: light ? [] : [k.box ?? [0, 0, 1000, 1000]],
        mask: light ? 'none' : 'box',
        rank: 5,
      });
    } else if (k.present === 'cannot_tell') {
      add({ key: `unsure:known:${k.id}`, severity: 'minor', category: 'unsure', words: `Couldn’t tell: ${p.check}`, itemIds: [], boxes: [], rank: 5 });
    }
  }

  const strong = lightSigns.some((s) => STRONG_LIGHT.includes(s));
  const lightingWrong = strong || lightSigns.filter((s) => !STRONG_LIGHT.includes(s)).length >= 2 || knownLight;
  if (strong || lightSigns.filter((s) => !STRONG_LIGHT.includes(s)).length >= 2) {
    add({ key: 'light', severity: 'must', category: 'light', words: `The light doesn’t match the design: ${lightSigns.map((s) => LIGHT_WORDS[s]).join(', ')}.`, itemIds: [], boxes: [], mask: 'none', rank: 5 });
  }

  // ---- 4.2 Looks fake: the strong sign, or 2 or more of the others.
  const fakeSigns = blind.fake_signs.filter((s) => s.present).map((s) => s.sign);
  const looksFake = fakeSigns.includes('outlines') || fakeSigns.filter((s) => s !== 'outlines').length >= 2;

  const checkedThings = new Set(checklist.counts.flatMap((c) => c.itemIds)).size + checklist.looks.length + checklist.runs.length + checklist.knownProblems.length + 1; // + the light
  return { checked: true, layoutWrong, looksFake, lightingWrong, fakeSigns, lightSigns, faults: ordered(faults), checkedThings };
}

// "north wall, lower units" → "lower units on the north wall".
const runWords = (wall: string) => {
  const m = wall.match(/^(.*wall), (.*)$/);
  return m ? `${m[2]} on the ${m[1]}` : `units on the ${wall}`;
};

const LIGHT_WORDS: Record<LightSign, string> = {
  designed_light_off: 'a light in the design is missing or off',
  extra_light: 'there’s a light the design doesn’t have',
  daylight_side: 'the daylight comes from the wrong side',
  burnt_out_or_black: 'parts are burnt out to white or lost in black',
  flat_light: 'the light is flat, with no soft shadows',
  shadows_disagree: 'the shadows point different ways',
  light_colour: 'the light is a different colour from the plan',
};

// Must-fix first, then the order of importance, then the bigger one.
function ordered(faults: Fault[]): Fault[] {
  return [...faults].sort((a, b) => (a.severity !== b.severity ? (a.severity === 'must' ? -1 : 1) : a.rank - b.rank || coverage(b.boxes) - coverage(a.boxes)));
}

// "Item faults": must-fix faults other than lighting (4.6).
export const itemFaults = (v: Verdict): Fault[] => v.faults.filter((f) => f.severity === 'must' && f.category !== 'light');
export const minorFaults = (v: Verdict): Fault[] => v.faults.filter((f) => f.severity === 'minor');
// Must-fix count for 4.7, with wrong lighting counted as one.
export const mustCount = (v: Verdict): number => itemFaults(v).length + (v.lightingWrong ? 1 : 0);

// ---- 4.6 What to do next ---------------------------------------------------

export type NextStep = { action: 'redo'; faults: Fault[] } | { action: 'patch'; faults: Fault[] } | { action: 'relight' } | { action: 'done' };

// Turn 1, on the better starting picture: the first line that applies.
export function turn1(v: Verdict): NextStep {
  const items = itemFaults(v);
  if (v.layoutWrong || items.length >= 4 || coverage(items.flatMap((f) => f.boxes)) > REDO_AREA_SHARE) return { action: 'redo', faults: items };
  if (items.length) return { action: 'patch', faults: items };
  if (v.lightingWrong || v.looksFake) return { action: 'relight' };
  return { action: 'done' };
}

// Turn 2, first the items, on the best picture so far. A fault already
// patched without success gets its area grown twice as far. Ignores the
// 40% limit. null = no item faults: go straight to the light.
export function turn2Items(v: Verdict, patchedBefore: string[]): ({ action: 'redo'; faults: Fault[] } | { action: 'patch'; faults: Fault[] }) | null {
  const items = itemFaults(v);
  if (v.layoutWrong) return { action: 'redo', faults: items };
  if (!items.length) return null;
  const before = new Set(patchedBefore);
  return { action: 'patch', faults: items.slice(0, 2).map((f) => (before.has(f.key) ? { ...f, grow: f.grow * 2 } : f)) };
}

// Turn 2, then the light, on the best picture after the items: relight if
// it's still wrong or fake, even with item faults left. Then stop.
export const turn2Light = (v: Verdict): boolean => v.checked && (v.lightingWrong || v.looksFake);

// ---- 4.7 Always keep the better picture ---------------------------------

// Whole pictures (the two starts, a redo, a relight): the first difference
// decides; equal keeps the earlier. Returns the one to keep.
export function betterWhole(earlier: Verdict, later: Verdict): 'earlier' | 'later' {
  if (earlier.checked !== later.checked) return earlier.checked ? 'earlier' : 'later';
  const tests: [number, number][] = [
    [+earlier.layoutWrong, +later.layoutWrong],
    [mustCount(earlier), mustCount(later)],
    [+earlier.looksFake, +later.looksFake],
    [earlier.fakeSigns.length + earlier.lightSigns.length, later.fakeSigns.length + later.lightSigns.length],
    [minorFaults(earlier).length, minorFaults(later).length],
  ];
  for (const [a, b] of tests) if (a !== b) return b < a ? 'later' : 'earlier';
  return 'earlier';
}

// The same fault in two checks: the same key, or (for faults placed only
// by a box, whose words vary) the same kind of fault in much the same place.
function sameFault(a: Fault, b: Fault): boolean {
  if (a.key === b.key) return true;
  return a.category === b.category && !a.itemIds.length && !b.itemIds.length && a.boxes.some((x) => b.boxes.some((y) => overlapShare(x, y) > 0.3));
}
const isNew = (f: Fault, before: Verdict) => !before.faults.some((b) => sameFault(b, f));

// A relight: judged whole, and rejected if it causes any must-fix fault the
// picture didn't have (paste-back can't protect a whole-picture change).
// `spoiled` is what to name in turn 2's request ("Last time the window
// moved. Keep it exactly as it is.").
export function judgeRelight(before: Verdict, after: Verdict): { keep: boolean; spoiled: Fault[] } {
  const spoiled = itemFaults(after).filter((f) => isNew(f, before));
  if (!after.checked || spoiled.length || (after.layoutWrong && !before.layoutWrong)) return { keep: false, spoiled };
  return { keep: betterWhole(before, after) === 'later', spoiled };
}

export interface PatchGroup {
  faultKeys: string[]; // the patched faults whose areas make this group
  boxes: Box1000[]; // their areas, grown
  keep: boolean;
}

// A patch, area by area (everything outside its areas is unchanged).
// Areas that touch or overlap are one group, kept or restored together.
// Keep a group if at least one of its faults is gone and it has no new
// must-fix fault; otherwise Step 8 restores it from the picture before the
// patch. No group kept = the patch is rejected.
export function judgePatch(before: Verdict, patched: Fault[], after: Verdict): { rejected: boolean; groups: PatchGroup[]; verdict: Verdict } {
  // Each patched fault's area: its boxes' bounds, grown as the mask is.
  const areas = patched.filter((f) => f.boxes.length).map((f) => ({ key: f.key, box: grown(bounds(f.boxes), f.grow * 1000) }));
  const groups: { keys: string[]; boxes: Box1000[] }[] = [];
  for (const a of areas) {
    const joined = groups.filter((g) => g.boxes.some((b) => meets(b, a.box)));
    const merged = { keys: [...joined.flatMap((g) => g.keys), a.key], boxes: [...joined.flatMap((g) => g.boxes), a.box] };
    for (const g of joined) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  const inGroup = (f: Fault, g: { boxes: Box1000[] }) => f.boxes.some((b) => g.boxes.some((x) => meets(x, b)));
  const decided: PatchGroup[] = groups.map((g) => {
    const gone = g.keys.some((k) => {
      const old = patched.find((f) => f.key === k)!;
      return !after.faults.some((f) => f.severity === 'must' && sameFault(old, f));
    });
    const spoiled = itemFaults(after).some((f) => inGroup(f, g) && isNew(f, before));
    return { faultKeys: g.keys, boxes: g.boxes, keep: gone && !spoiled };
  });

  // The new list: what the check found in kept areas, the old faults of
  // restored areas, and whatever it noticed elsewhere (already there, so
  // listed, but never counted against the patch).
  const groupOf = (f: Fault) => decided.find((g) => inGroup(f, g));
  const faults = [
    ...after.faults.filter((f) => {
      const g = groupOf(f);
      return !g || g.keep;
    }),
    ...before.faults.filter((f) => groupOf(f) && !groupOf(f)!.keep),
  ];
  const unique = faults.filter((f, i) => faults.findIndex((x) => x.key === f.key) === i);
  const rejected = !decided.some((g) => g.keep);
  return { rejected, groups: decided, verdict: rejected ? before : { ...after, faults: ordered(unique) } };
}
