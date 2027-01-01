// src/lib/pictureCheck/checklist.ts
//
// The checklist for one picture (§174, docs/SELF_CHECKING_PICTURES_SPEC.md
// Step 4): what the inspectors (Step 5) are asked about and what the
// decision (Step 6) compares their answers with. Built by plain code from
// the in-view brief (inView.ts) and the item map, never by an AI: the
// design is the answer key.
//
// Every id here is an item-map tag ("cabinet:<id>", "opening:<id>"), so a
// fault points straight at the item's pixels for a mask (Step 8).
//
// No customer data: the in-view brief has none (it calls every design
// "Kitchen"), and nothing else goes in.

import { shortFinish, STYLED_PROPS, type BriefStyling, type CabinetEntry, type RenderBrief } from '../renderBrief';
import type { PlacedApplianceItem } from '../../types/appliance';
import { itemTag, type ItemInView, type ItemMapSummary } from './itemMap';
import { problemsForPrompt, type Area, type ProblemInUse } from './knownProblemRules';
import { sideOf, type Side } from './inView';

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

const APPLIANCE_KIND: Partial<Record<PlacedApplianceItem['applianceType'], ItemKind>> = {
  chimney: 'chimney',
  stove: 'hob',
  sink: 'sink',
  fridge: 'fridge',
  oven: 'oven',
  otg: 'oven',
  microwave: 'microwave',
  dishwasher: 'dishwasher',
  'water-purifier': 'water_purifier',
  stool: 'stool',
  chair: 'stool',
};

export const MAX_LOOKS = 20;

export interface Checklist {
  counts: { kind: ItemKind; min: number; max: number; itemIds: string[] }[];
  looks: { id: string; words: string; itemIds: string[]; severity: 'must' | 'minor' }[];
  runs: { wall: string; itemIds: string[]; words: string }[]; // left to right
  anchors: { itemId: string; kind: ItemKind; box: [number, number, number, number] }[];
  pairs: { upperId: string; lowerId: string }[]; // chimney over hob
  lightPlan: { words: string; onItemIds: string[]; daylightFrom?: Side | 'front' };
  knownProblems: (ProblemInUse & { where: Area })[];
  allowedExtras: string[];
}

// Brief entries of a kind, with the map's view of each.
function withView<T extends { itemId?: string }>(entries: T[], kind: Parameters<typeof itemTag>[0], byTag: Map<string, ItemInView>) {
  return entries
    .map((e) => ({ e, tag: e.itemId ? itemTag(kind, e.itemId) : '', seen: e.itemId ? byTag.get(itemTag(kind, e.itemId)) : undefined }))
    .filter((x) => x.seen && x.seen.visibility !== 'out') as { e: T; tag: string; seen: ItemInView }[];
}

const tier = (c: CabinetEntry) => (/wall-hung|wall unit/i.test(c.type) ? 'wall' : /tall|pantry/i.test(c.type) ? 'tall' : 'base');
const TIER_WORDS = { base: 'Base cabinets', wall: 'Wall cabinets', tall: 'Tall units' } as const;

// A front that looks different from a plain door: glass, open shelves, a
// tambour. Its own looks line, or a glass door drawn as open shelves goes
// unnoticed (Step 0, Neha Verma's kitchen).
function specialFront(c: CabinetEntry): string | null {
  const s = c.fronts.summary.toLowerCase();
  if (s.includes('glass')) return `with ${s.match(/[\w ]*glass/)?.[0]?.trim() ?? 'glass'} doors`;
  if (s.includes('tambour') || s.includes('roll-up')) return 'with a roll-up tambour shutter';
  if (c.fronts.openShelves > 0 && c.fronts.panels.length === 0) return 'with open shelves';
  return null;
}

export function buildChecklist(args: {
  brief: RenderBrief; // the in-view brief (its entries carry itemId)
  summary: ItemMapSummary;
  applianceTypes: Record<string, PlacedApplianceItem['applianceType']>; // appliance id → type
  freestandingCabinetIds: Set<string>; // islands
  problems: ProblemInUse[]; // known_problems_in_use()
  seen?: Record<string, number>; // how often each problem was found (Steps 6-7)
  styling: BriefStyling;
}): Checklist {
  const { brief, summary } = args;
  const byTag = new Map(summary.items.map((i) => [i.tag, i]));
  const cabinets = withView(brief.cabinets, 'cabinet', byTag);
  const appliances = withView(brief.appliances, 'appliance', byTag);
  const openings = withView(brief.openings, 'opening', byTag);
  const lights = withView(brief.lighting.fixtures, 'fixture', byTag);

  // ---- Counts: at least the clear ones, at most those plus the partly visible.
  const byKind = new Map<ItemKind, ItemInView[]>();
  const add = (kind: ItemKind | undefined, seen: ItemInView) => kind && byKind.set(kind, [...(byKind.get(kind) ?? []), seen]);
  for (const { e, seen } of appliances) {
    const kind = APPLIANCE_KIND[args.applianceTypes[e.itemId!]];
    add(kind, seen);
    // The tap is part of the sink model: one tap per sink.
    if (kind === 'sink') add('tap', seen);
  }
  for (const { e, seen } of openings) add(e.kind.toLowerCase() === 'window' ? 'window' : e.kind.toLowerCase() === 'door' ? 'door' : undefined, seen);
  for (const { e, seen } of lights) if (/pendant/i.test(e.kind)) add('pendant', seen);
  for (const { e, seen } of cabinets) {
    if (tier(e) === 'tall') add('tall_unit', seen);
    if (args.freestandingCabinetIds.has(e.itemId!)) add('island', seen);
  }
  const counts = ITEM_KINDS.map((kind) => {
    const xs = byKind.get(kind) ?? [];
    const min = xs.filter((x) => x.visibility === 'clear').length;
    // Islands are counted as one however many units make one.
    return kind === 'island' && xs.length
      ? { kind, min: min ? 1 : 0, max: 1, itemIds: xs.map((x) => x.tag) }
      : { kind, min, max: xs.length, itemIds: xs.map((x) => x.tag) };
  });

  // ---- Looks: must-fix first, then by size in the picture; at most 20.
  type Look = Checklist['looks'][number] & { share: number };
  const looks: Look[] = [];
  const share = (tags: string[]) => tags.reduce((s, t) => s + (byTag.get(t)?.share ?? 0), 0);
  const groups = new Map<string, { words: string; tags: string[] }>();
  for (const { e, tag } of cabinets) {
    const front = specialFront(e);
    const words = `${TIER_WORDS[tier(e)]}${front ? ` ${front}` : ''}: ${shortFinish(e.finish, 'plain, as in the layout image')}`;
    groups.set(words, { words, tags: [...(groups.get(words)?.tags ?? []), tag] });
  }
  let n = 0;
  for (const g of groups.values()) looks.push({ id: `cabinets-${++n}`, words: g.words, itemIds: g.tags, severity: 'must', share: share(g.tags) });
  const counterTags = cabinets.map(({ e }) => itemTag('countertop', e.itemId!)).filter((t) => byTag.get(t) && byTag.get(t)!.visibility !== 'out');
  if (brief.countertop && counterTags.length) {
    looks.push({ id: 'countertop', words: `Countertop: ${shortFinish(brief.countertop.finish, 'plain polished light-grey stone')}`, itemIds: counterTags, severity: 'must', share: share(counterTags) });
  }
  for (const w of brief.room.walls) {
    const tag = itemTag('wall', w.wall);
    if (w.open || !byTag.get(tag) || byTag.get(tag)!.visibility === 'out') continue;
    looks.push({ id: `wall-${w.wall}`, words: `The ${w.wall} wall: ${shortFinish(w.finish, 'matte off-white plaster')}`, itemIds: [tag], severity: 'must', share: share([tag]) });
  }
  for (const [surface, f, unset] of [
    ['floor', brief.room.floor, 'plain light-grey tiles'],
    ['ceiling', brief.room.ceiling, 'plain white'],
  ] as const) {
    const tag = itemTag(surface, surface);
    if (!byTag.get(tag) || byTag.get(tag)!.visibility === 'out') continue;
    looks.push({ id: surface, words: `${surface === 'floor' ? 'Floor' : 'Ceiling'}: ${shortFinish(f, unset)}`, itemIds: [tag], severity: 'must', share: share([tag]) });
  }
  for (const { e, tag } of appliances) {
    if (!e.appearance) continue;
    looks.push({ id: `appliance-${e.itemId}`, words: `${e.type}: ${e.appearance}`, itemIds: [tag], severity: 'must', share: share([tag]) });
  }
  const handled = cabinets.filter(({ e }) => e.handle);
  if (handled.length) {
    const h = handled[0].e.handle!;
    const tags = handled.map((x) => x.tag);
    looks.push({ id: 'handles', words: `Handles: ${h.colourName} ${h.finish} ${h.kind}`.replace(/\s+/g, ' '), itemIds: tags, severity: 'minor', share: share(tags) });
  }
  looks.sort((a, b) => (a.severity === b.severity ? b.share - a.share : a.severity === 'must' ? -1 : 1));

  // ---- Runs: each wall's visible units, left to right, by tier.
  const runs: Checklist['runs'] = [];
  const onWall = new Map<string, typeof cabinets>();
  for (const x of cabinets) {
    if (!x.e.against) continue;
    const key = `${x.e.against.wall}|${tier(x.e) === 'wall' ? 'wall' : 'base'}`;
    onWall.set(key, [...(onWall.get(key) ?? []), x]);
  }
  for (const [key, xs] of onWall) {
    const [wall, t] = key.split('|');
    const ordered = [...xs].sort((a, b) => a.e.against!.fromLeftMm - b.e.against!.fromLeftMm);
    runs.push({
      wall: `${wall} wall, ${t === 'wall' ? 'upper units' : 'lower units'}`,
      itemIds: ordered.map((x) => x.tag),
      words: ordered.map((x) => `${x.e.type}${specialFront(x.e) ? ` ${specialFront(x.e)}` : ''}`).join(', '),
    });
  }

  // ---- Anchors: clearly visible hob, sink, fridge, chimney, tall unit, window, door.
  const anchorKinds = new Set<ItemKind>(['hob', 'sink', 'fridge', 'chimney', 'tall_unit', 'window', 'door']);
  const anchors: Checklist['anchors'] = [];
  for (const [kind, xs] of byKind) {
    if (!anchorKinds.has(kind)) continue;
    for (const x of xs) if (x.visibility === 'clear' && x.box1000 && !anchors.some((a) => a.itemId === x.tag)) anchors.push({ itemId: x.tag, kind, box: x.box1000 });
  }

  // ---- Pairs: a chimney over a hob on the same wall, both in view.
  const pairs: Checklist['pairs'] = [];
  for (const ch of appliances.filter(({ e }) => args.applianceTypes[e.itemId!] === 'chimney')) {
    const hob = appliances.find(
      ({ e }) =>
        args.applianceTypes[e.itemId!] === 'stove' &&
        e.against?.wall === ch.e.against?.wall &&
        Math.min(e.box.maxX, ch.e.box.maxX) > Math.max(e.box.minX, ch.e.box.minX) &&
        Math.min(e.box.maxY, ch.e.box.maxY) > Math.max(e.box.minY, ch.e.box.minY)
    );
    if (hob) pairs.push({ upperId: ch.tag, lowerId: hob.tag });
  }

  // ---- Light plan: the lights in view that are on, daylight through the
  // windows in view, and light from outside the picture (never named).
  const on = lights.filter(({ e }) => e.on);
  const daylit = openings.filter(({ e }) => e.daylight);
  const words = [
    daylit.length ? `Daylight through the ${daylit.length === 1 ? 'window' : `${daylit.length} windows`} in view.` : '',
    on.length ? `${on.length === 1 ? 'One light' : `${on.length} lights`} in view ${on.length === 1 ? 'is' : 'are'} on: ${on.map(({ e }) => e.kind.toLowerCase()).join(', ')}.` : '',
    ...(brief.inView?.offCameraLight ?? []),
  ]
    .filter(Boolean)
    .join(' ');
  let daylightFrom: Checklist['lightPlan']['daylightFrom'];
  if (daylit.length && brief.view) {
    const o = daylit[0].e;
    const along = o.fromLeftMm + o.widthMm / 2;
    // The opening's centre on its wall, in room millimetres (fromLeft is
    // measured from the wall's left corner as you face it).
    const w = brief.room.widthMm;
    const d = brief.room.depthMm;
    const at = { north: { x: along, y: 0 }, east: { x: w, y: along }, south: { x: w - along, y: d }, west: { x: 0, y: d - along } }[o.wall];
    const side = sideOf(brief.view, { ...at, z: o.sillMm + o.heightMm / 2 });
    daylightFrom = side === 'left' || side === 'right' ? side : 'front';
  } else {
    const first = (brief.inView?.offCameraLight ?? []).find((l) => l.startsWith('Soft daylight'));
    if (first) daylightFrom = first.includes('the left') ? 'left' : first.includes('the right') ? 'right' : first.includes('behind') ? 'behind' : 'above';
  }

  // ---- Known problems: only those whose "Where?" is in view.
  const inView = new Set<Area>();
  if (appliances.length) inView.add('appliances');
  if (openings.length) inView.add('windows_doors');
  if (cabinets.length) inView.add('cabinets');
  if (summary.items.some((i) => i.visibility !== 'out' && ['wall', 'floor', 'ceiling', 'countertop', 'patch'].includes(i.kind))) inView.add('surfaces');

  return {
    counts,
    looks: looks.slice(0, MAX_LOOKS).map((l) => ({ id: l.id, words: l.words, itemIds: l.itemIds, severity: l.severity })),
    runs,
    anchors,
    pairs,
    lightPlan: { words, onItemIds: on.map((x) => x.tag), daylightFrom },
    knownProblems: problemsForPrompt(args.problems, inView, args.seen),
    allowedExtras: args.styling === 'styled' ? STYLED_PROPS.split(', ') : [],
  };
}

// The "For making the picture" texts of the problems in view, for the
// prompt, after the design facts (spec Step 3). Empty = nothing added.
export function qualityNotes(checklist: Checklist): string[] {
  return checklist.knownProblems.map((p) => p.picture);
}
