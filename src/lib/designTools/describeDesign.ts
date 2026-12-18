// src/lib/designTools/describeDesign.ts
//
// The design agent's describe_design tool (§164): the design as the agent
// needs to plan the next step. For each wall, in "from the left as you
// face it" millimetres (the frame every other tool takes):
//
//   - its openings;
//   - what stands along it at two levels, BASE (floor to counter) and
//     WALL (the wall-unit band), and the FREE stretches between.
//
// "Along it" means anything whose footprint enters the wall's strip
// (a base unit's depth, or a wall unit's): so a corner unit on the next
// wall, a pillar, a fridge, or a tall unit all take their share, and the
// agent can hand a free stretch straight to fit_run. A door blocks both
// levels; a window blocks the base level only below counter height and
// the wall level where it reaches the wall-unit band.
//
// Everything else (an island, a free-standing table) is listed apart.

import type { WallOrientation } from '../../types/layout';
import { currentFootprintRect } from '../footprint';
import { wallOpenings } from '../openSides';
import { surfaceLengthMm } from '../surfacePatches';
import { DEFAULT_STANDARD_SIZES, type StandardSizes } from '../standardSizes';
import type { DesignContext } from './fillRun';

export type Level = 'base' | 'wall';

export interface SpanItem {
  id: string;
  what: string;
  fromLeftMm: number;
  toLeftMm: number;
}

export interface WallDescription {
  wall: WallOrientation;
  lengthMm: number;
  open: boolean;
  openings: { kind: string; fromLeftMm: number; widthMm: number; sillMm: number; heightMm: number }[];
  base: { items: SpanItem[]; free: [number, number][] };
  wallLevel: { items: SpanItem[]; free: [number, number][] };
}

const COUNTER_MM = 900;
// The wall-unit band the WALL level means: bottom to top of a usual wall unit.
const WALL_BAND = { from: 1400, to: 2200 };
const WALLS: WallOrientation[] = ['north', 'east', 'south', 'west'];

interface Box {
  id: string;
  what: string;
  rect: { x: number; y: number; widthMm: number; depthMm: number };
  bottom: number;
  top: number;
}

// The wall's strip [a, b) along it and [0, depth) into the room, as a
// "from the left" interval for a rect that enters it, or null.
function alongWall(wall: WallOrientation, r: Box['rect'], depth: number, dims: { widthMm: number; depthMm: number }): [number, number] | null {
  const W = dims.widthMm;
  const D = dims.depthMm;
  const eps = 1;
  switch (wall) {
    case 'north':
      return r.y < depth - eps ? [r.x, r.x + r.widthMm] : null;
    case 'south':
      return r.y + r.depthMm > D - depth + eps ? [W - r.x - r.widthMm, W - r.x] : null;
    case 'east':
      return r.x + r.widthMm > W - depth + eps ? [r.y, r.y + r.depthMm] : null;
    case 'west':
      return r.x < depth - eps ? [D - r.y - r.depthMm, D - r.y] : null;
  }
}

function freeStretches(taken: [number, number][], length: number): [number, number][] {
  const sorted = taken.map(([a, b]) => [Math.max(0, a), Math.min(length, b)] as [number, number]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  const free: [number, number][] = [];
  let at = 0;
  for (const [a, b] of sorted) {
    if (a > at) free.push([Math.round(at), Math.round(a)]);
    at = Math.max(at, b);
  }
  if (at < length) free.push([Math.round(at), Math.round(length)]);
  return free.filter(([a, b]) => b - a >= 1);
}

export function describeDesign(ctx: DesignContext, standard: StandardSizes = DEFAULT_STANDARD_SIZES): { walls: WallDescription[]; standalone: SpanItem[] } {
  const dims = ctx.layout.dimensions;
  const boxes: Box[] = [
    ...ctx.cabinets.map((c) => ({ id: c.id, what: `${c.moduleType} ${c.widthMm}`, rect: currentFootprintRect(c), bottom: c.elevationMm, top: c.elevationMm + c.heightMm })),
    ...ctx.appliances.map((a) => ({ id: a.id, what: a.applianceType, rect: currentFootprintRect(a), bottom: a.elevationMm, top: a.elevationMm + a.heightMm })),
    ...ctx.obstacles.map((o) => ({ id: o.id, what: o.type, rect: currentFootprintRect(o), bottom: o.elevationMm, top: o.elevationMm + o.heightMm })),
  ];
  // Items on the counter (a hob, a toaster) and the sink in its unit sit
  // inside a base unit's band without taking floor: they don't block.
  const atBase = (b: Box) => b.bottom < COUNTER_MM - 100;
  const atWall = (b: Box) => b.bottom < WALL_BAND.to && b.top > WALL_BAND.from;
  const seen = new Set<string>();

  const walls = WALLS.map((wall): WallDescription => {
    const w = ctx.layout.walls.find((x) => x.orientation === wall);
    const length = surfaceLengthMm(wall, dims);
    const flip = wall === 'south' || wall === 'west';
    const openings = wallOpenings(w).map((o) => ({
      kind: o.kind,
      fromLeftMm: flip ? length - o.offsetMm - o.widthMm : o.offsetMm,
      widthMm: o.widthMm,
      sillMm: o.sillMm,
      heightMm: o.heightMm,
    }));
    const level = (depth: number, test: (b: Box) => boolean, blocks: (o: (typeof openings)[number]) => boolean) => {
      const items: SpanItem[] = [];
      for (const b of boxes.filter(test)) {
        const span = alongWall(wall, b.rect, depth, dims);
        if (!span) continue;
        seen.add(b.id);
        items.push({ id: b.id, what: b.what, fromLeftMm: Math.round(span[0]), toLeftMm: Math.round(span[1]) });
      }
      items.sort((p, q) => p.fromLeftMm - q.fromLeftMm);
      const taken: [number, number][] = [
        ...items.map((i) => [i.fromLeftMm, i.toLeftMm] as [number, number]),
        ...openings.filter(blocks).map((o) => [o.fromLeftMm, o.fromLeftMm + o.widthMm] as [number, number]),
      ];
      return { items, free: w?.open ? [] : freeStretches(taken, length) };
    };
    return {
      wall,
      lengthMm: length,
      open: !!w?.open,
      openings,
      base: level(standard.base.depthMm, atBase, (o) => o.sillMm < COUNTER_MM),
      wallLevel: level(standard.wall.depthMm, atWall, (o) => o.sillMm < WALL_BAND.to && o.sillMm + o.heightMm > WALL_BAND.from),
    };
  });

  const standalone = boxes
    .filter((b) => !seen.has(b.id))
    .map((b) => ({ id: b.id, what: b.what, fromLeftMm: Math.round(b.rect.x), toLeftMm: Math.round(b.rect.x + b.rect.widthMm) }));
  return { walls, standalone };
}
