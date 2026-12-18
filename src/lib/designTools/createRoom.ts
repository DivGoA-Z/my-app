// src/lib/designTools/createRoom.ts
//
// The design agent's create_room tool (§161): the room's size, which
// sides are open, and its doors and windows, as the four walls the editor
// stores. Openings are given the way a person measures them, from the
// wall's LEFT corner as you face it; this converts to the stored frame
// (from the wall's start, low x or y), so the agent never has to know
// that south and west walls count backwards.
//
// Refuses (returns `problems`, no room) only for what can't be built:
// a size that isn't positive, an opening off its wall or overlapping
// another. A small or unusual room is fine; that's the market (CLAUDE.md).

import type { RoomDimensions, Wall, WallOrientation } from '../../types/layout';
import { createOpening, type OpeningKind, type WallOpening } from '../../types/opening';
import { surfaceLengthMm, wallXFromLeft } from '../surfacePatches';

export interface CreateRoomOpening {
  wall: WallOrientation;
  kind: OpeningKind;
  fromLeftMm: number;
  // Defaults: door 900×2100 at 0, window 1200×1200 at a 900 sill,
  // pass-through 900×700 at 1000 (types/opening.ts).
  widthMm?: number;
  heightMm?: number;
  sillMm?: number;
}

export interface CreateRoomInput {
  widthMm: number; // west to east
  depthMm: number; // north to south
  ceilingHeightMm?: number;
  // Sides with no wall (§146), e.g. a kitchen open to the living room.
  openSides?: WallOrientation[];
  openings?: CreateRoomOpening[];
}

export interface CreateRoomResult {
  room?: { dimensions: RoomDimensions; walls: Wall[] };
  problems: string[];
}

const WALLS: WallOrientation[] = ['north', 'east', 'south', 'west'];

export function createRoom(input: CreateRoomInput, newId: () => string = () => crypto.randomUUID()): CreateRoomResult {
  const problems: string[] = [];
  const ceiling = input.ceilingHeightMm ?? 2700;
  if (!(input.widthMm > 0) || !(input.depthMm > 0) || !(ceiling > 0)) {
    return { problems: ['Width, depth and ceiling height must be more than 0 mm.'] };
  }
  const dims = { widthMm: input.widthMm, depthMm: input.depthMm, ceilingHeightMm: ceiling };
  const open = new Set(input.openSides ?? []);

  const openings = new Map<WallOrientation, WallOpening[]>(WALLS.map((w) => [w, []]));
  (input.openings ?? []).forEach((o, i) => {
    const base = createOpening(o.kind, o.wall, 0);
    const widthMm = o.widthMm ?? base.widthMm;
    const heightMm = o.heightMm ?? base.heightMm;
    const sillMm = o.sillMm ?? base.sillMm;
    const length = surfaceLengthMm(o.wall, dims);
    const where = `Opening ${i + 1} (${o.kind} on the ${o.wall} wall)`;
    if (open.has(o.wall)) return void problems.push(`${where}: the ${o.wall} side is open, there is no wall to put it in.`);
    if (o.fromLeftMm < 0 || o.fromLeftMm + widthMm > length) return void problems.push(`${where}: ${o.fromLeftMm}–${o.fromLeftMm + widthMm} mm runs off the ${length} mm wall.`);
    if (sillMm + heightMm > ceiling) return void problems.push(`${where}: its top (${sillMm + heightMm} mm) is above the ${ceiling} mm ceiling.`);
    const offsetMm = wallXFromLeft(o.wall, o.fromLeftMm, widthMm, dims);
    const onWall = openings.get(o.wall)!;
    if (onWall.some((p) => p.offsetMm < offsetMm + widthMm && p.offsetMm + p.widthMm > offsetMm)) {
      return void problems.push(`${where}: overlaps another opening on that wall.`);
    }
    onWall.push({ ...base, id: newId(), offsetMm, widthMm, heightMm, sillMm });
  });
  if (problems.length) return { problems };

  const walls: Wall[] = WALLS.map((orientation) => ({
    id: `wall_${orientation}`,
    orientation,
    lengthMm: surfaceLengthMm(orientation, dims),
    openings: openings.get(orientation)!,
    ...(open.has(orientation) ? { open: true } : {}),
  }));
  return { room: { dimensions: dims, walls }, problems };
}
