// src/lib/pictureCheck/inView.ts
//
// A brief that only mentions what the camera can see (§174,
// docs/SELF_CHECKING_PICTURES_SPEC.md Step 4). With Self-checking pictures
// on, the design is narrowed to the items the item map (itemMap.ts) finds
// clearly or partly visible before the brief is built, so its counts, wall
// text, lights and finish photos all follow. Out-of-view items are left out
// completely, never listed as "do not draw": naming a thing invites it.
//
// Two things stay, in other words:
//   * light: a window or lamp outside the shot still lights the room, so
//     the light it gives is kept without naming its source ("Soft daylight
//     enters from the left, from outside the picture.");
//   * size by comparison, for clearly visible windows and chimney-and-hob,
//     which picture models follow better than millimetres (a guess; the
//     trial will show): "The chimney is the same width as the hob below it."
//
// The customer's name can be a design's name, which the brief and the file
// names carry, so an in-view brief calls every design "Kitchen" (§97: no
// customer data in a prompt).

import { carriesCountertop } from '../cabinetGeometry';
import { resolveAllFixtures } from '../fixtures';
import { currentFootprintRect } from '../footprint';
import { wallOpenings } from '../openSides';
import type { FinishDescription, RenderBrief, RenderBriefInput, RenderBriefView } from '../renderBrief';
import type { WallOrientation } from '../../types/layout';
import type { WallOpening } from '../../types/opening';
import { itemTag, type ItemMapSummary } from './itemMap';

// A neutral name for the design in an in-view brief and its file names.
export const IN_VIEW_DESIGN_NAME = 'Kitchen';

export function inViewTags(summary: ItemMapSummary): Set<string> {
  return new Set(summary.items.filter((i) => i.visibility !== 'out').map((i) => i.tag));
}

export function clearTags(summary: ItemMapSummary): Set<string> {
  return new Set(summary.items.filter((i) => i.visibility === 'clear').map((i) => i.tag));
}

// Where a point is from the camera, for light from outside the picture.
export type Side = 'left' | 'right' | 'above' | 'behind';

export function sideOf(view: RenderBriefView, point: { x: number; y: number; z: number }): Side {
  const dx = point.x - view.positionMm.x;
  const dy = point.y - view.positionMm.y;
  // Room y runs south; a heading is clockwise from north.
  const bearing = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const rel = ((((bearing - view.headingDeg) % 360) + 540) % 360) - 180;
  if (Math.abs(rel) > 100) return 'behind';
  const elevation = (Math.atan2(point.z - view.positionMm.z, Math.hypot(dx, dy)) * 180) / Math.PI;
  if (elevation - view.pitchDeg > view.verticalFovDeg / 2) return 'above';
  return rel < 0 ? 'left' : 'right';
}

const FROM: Record<Side, string> = {
  left: 'from the left, from outside the picture',
  right: 'from the right, from outside the picture',
  above: 'from above the picture',
  behind: 'from behind the camera',
};

// The centre of an opening in room millimetres.
function openingCentre(op: WallOpening, roomW: number, roomD: number): { x: number; y: number; z: number } {
  const along = op.offsetMm + op.widthMm / 2;
  const z = op.sillMm + op.heightMm / 2;
  switch (op.wallId) {
    case 'north':
      return { x: along, y: 0, z };
    case 'south':
      return { x: along, y: roomD, z };
    case 'west':
      return { x: 0, y: along, z };
    default:
      return { x: roomW, y: along, z };
  }
}

// What a window or lamp outside the picture gives, without naming it. One
// sentence per side for daylight; lamps that are on, grouped by side and
// said by their light's colour only.
export function offCameraLight(input: RenderBriefInput, view: RenderBriefView, inView: Set<string>): string[] {
  const { layout } = input;
  const roomW = layout.dimensions.widthMm;
  const roomD = layout.dimensions.depthMm;
  const lines: string[] = [];
  const daylightSides = new Set<Side>();
  for (const op of layout.walls.flatMap((w) => wallOpenings(w))) {
    if (inView.has(itemTag('opening', op.id)) || !op.daylight?.enabled) continue;
    daylightSides.add(sideOf(view, openingCentre(op, roomW, roomD)));
  }
  for (const side of daylightSides) lines.push(`Soft daylight enters ${FROM[side]}.`);
  const lampSides = new Map<Side, number[]>();
  for (const p of resolveAllFixtures(layout, input.cabinets, input.fixtureCatalog)) {
    if (inView.has(itemTag('fixture', p.fixture.id)) || !p.fixture.enabled) continue;
    const side = sideOf(view, { x: p.xMm, y: p.yMm, z: p.zMm });
    lampSides.set(side, [...(lampSides.get(side) ?? []), p.item.colorTempK]);
  }
  for (const [side, temps] of lampSides) {
    const k = Math.round(temps.reduce((a, b) => a + b, 0) / temps.length);
    const colour = k <= 3500 ? 'Warm' : k >= 5000 ? 'Cool white' : 'Neutral white';
    lines.push(`${colour} light also falls ${FROM[side]}.`);
  }
  return lines;
}

type Span = { from: number; to: number };
const overlapMm = (a: Span, b: Span) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));

// Which wall an item stands against (within 50 mm), and its span along it
// in the wall's own "along" direction (+x on north/south, +y on west/east,
// the same one an opening's offsetMm uses).
function againstWall(item: Parameters<typeof currentFootprintRect>[0], roomW: number, roomD: number): { wall: WallOrientation; span: Span } | null {
  const r = currentFootprintRect(item);
  const near = 50;
  if (r.y <= near) return { wall: 'north', span: { from: r.x, to: r.x + r.widthMm } };
  if (r.y + r.depthMm >= roomD - near) return { wall: 'south', span: { from: r.x, to: r.x + r.widthMm } };
  if (r.x <= near) return { wall: 'west', span: { from: r.y, to: r.y + r.depthMm } };
  if (r.x + r.widthMm >= roomW - near) return { wall: 'east', span: { from: r.y, to: r.y + r.depthMm } };
  return null;
}

function comparedWith(ratio: number): string {
  if (ratio < 0.6) return 'about half as wide as';
  if (ratio < 0.88) return 'a little narrower than';
  if (ratio <= 1.12) return 'about as wide as';
  if (ratio <= 1.6) return 'a little wider than';
  return 'about twice as wide as';
}

// Units standing free of every wall: an island, for the checklist's counts.
export function freestandingIds(cabinets: RenderBriefInput['cabinets'], roomW: number, roomD: number): Set<string> {
  return new Set(cabinets.filter((c) => !againstWall(c, roomW, roomD)).map((c) => c.id));
}

// Spec Step 4: size by comparison, for clearly visible windows and for a
// chimney over a hob when both are clearly visible.
export function sizeHints(input: RenderBriefInput, clear: Set<string>): string[] {
  const { layout } = input;
  const roomW = layout.dimensions.widthMm;
  const roomD = layout.dimensions.depthMm;
  const hints: string[] = [];

  const baseUnits = input.cabinets.filter((c) => carriesCountertop(c)).map((c) => ({ c, at: againstWall(c, roomW, roomD) }));
  for (const op of layout.walls.flatMap((w) => wallOpenings(w))) {
    if (op.kind !== 'window' || !clear.has(itemTag('opening', op.id))) continue;
    const span = { from: op.offsetMm, to: op.offsetMm + op.widthMm };
    const below = baseUnits.filter(({ at }) => at && at.wall === op.wallId && (at.span.from + at.span.to) / 2 >= span.from && (at.span.from + at.span.to) / 2 <= span.to);
    if (!below.length) continue;
    const total = below.reduce((s, { at }) => s + (at!.span.to - at!.span.from), 0);
    const units = below.length === 1 ? 'the base unit' : `the ${below.length} base units`;
    hints.push(`The window is ${comparedWith(op.widthMm / total)} ${units} below it.`);
  }

  const chimneys = input.appliances.filter((a) => a.applianceType === 'chimney' && clear.has(itemTag('appliance', a.id)));
  const hobs = input.appliances.filter((a) => a.applianceType === 'stove' && clear.has(itemTag('appliance', a.id)));
  for (const ch of chimneys) {
    const c = againstWall(ch, roomW, roomD);
    if (!c) continue;
    const hob = hobs
      .map((h) => ({ h, at: againstWall(h, roomW, roomD) }))
      .find(({ at }) => at && at.wall === c.wall && overlapMm(at.span, c.span) > 0);
    if (!hob) continue;
    const ratio = ch.widthMm / hob.h.widthMm;
    hints.push(ratio >= 0.9 && ratio <= 1.1 ? 'The chimney is the same width as the hob below it.' : `The chimney is ${comparedWith(ratio)} the hob below it.`);
  }
  return hints;
}

// The design narrowed to what the camera sees, ready for buildRenderBrief.
// `input.view` must be the camera's (the caller sets it first).
export function inViewBriefInput(input: RenderBriefInput, summary: ItemMapSummary): RenderBriefInput {
  const inView = inViewTags(summary);
  const clear = clearTags(summary);
  const seen = (kind: Parameters<typeof itemTag>[0], id: string) => inView.has(itemTag(kind, id));
  const { layout } = input;
  const narrowedLayout = {
    ...layout,
    name: IN_VIEW_DESIGN_NAME,
    walls: layout.walls.map((w) => (w.openings ? { ...w, openings: w.openings.filter((o) => seen('opening', o.id)) } : w)),
    fixtures: (layout.fixtures ?? []).filter((f) => seen('fixture', f.id)),
  };
  // A cabinet stays when it or its worktop is seen.
  const cabinets = input.cabinets.filter((c) => seen('cabinet', c.id) || seen('countertop', c.id));
  const narrowed: RenderBriefInput = {
    ...input,
    layout: narrowedLayout,
    cabinets,
    appliances: input.appliances.filter((a) => seen('appliance', a.id)),
    obstacles: input.obstacles.filter((o) => seen('obstacle', o.id)),
  };
  return {
    ...narrowed,
    inView: {
      wholeDesign: { layout, cabinets: input.cabinets, appliances: input.appliances, obstacles: input.obstacles, fixtureCatalog: input.fixtureCatalog },
      offCameraLight: input.view ? offCameraLight(input, input.view, inView) : [],
      sizeHints: sizeHints(narrowed, clear),
    },
  };
}

// What the picture will have to guess (spec Step 4's grey note): visible
// appliances with no "Looks like (for AI images)", and visible finishes
// with no photo. Each with the Catalogue section that fixes it.
export interface PictureGuess {
  words: string;
  section: 'appliances' | 'finishes';
}

export function pictureGuesses(brief: RenderBrief): PictureGuess[] {
  const out: PictureGuess[] = [];
  const seenTypes = new Set<string>();
  for (const a of brief.appliances) {
    if (a.appearance || seenTypes.has(a.type)) continue;
    seenTypes.add(a.type);
    const noun = a.type === 'Stove / Hob' ? 'hob' : a.type.toLowerCase();
    out.push({ words: `how your ${noun} looks`, section: 'appliances' });
  }
  const finishes = new Map<string, FinishDescription>();
  const note = (f: FinishDescription | null | undefined) => f && !f.swatchImageUrl && !f.colourHex && finishes.set(f.id, f);
  for (const c of brief.cabinets) note(c.finish);
  note(brief.countertop?.finish);
  for (const w of brief.room.walls) if (!w.open) note(w.finish);
  note(brief.room.floor);
  note(brief.room.ceiling);
  for (const f of finishes.values()) out.push({ words: `the ${f.type.toLowerCase()} photo for ‘${f.name}’`, section: 'finishes' });
  return out;
}
