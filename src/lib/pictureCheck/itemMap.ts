// src/lib/pictureCheck/itemMap.ts
//
// The item map (§171, docs/SELF_CHECKING_PICTURES_SPEC.md Step 2): a hidden
// picture from the same camera as the line drawing and colour preview in
// which every item is one flat colour, so code knows exactly which pixels
// belong to which item. This file is the pure part: the colour code, and
// what a map says about each item (how many pixels, its box, whether it's
// clearly visible, partly visible or out of view). The 3D side that draws
// the map is itemMapRender.ts.
//
// Items are found in the 3D scene by a tag on the group that draws them
// (ITEM_MAP_TAG, set in Room3DCanvas): "cabinet:<id>", "wall:north", and so
// on. A mesh belongs to the nearest tagged group above it; untagged meshes
// are drawn as "nothing" (index 0), so they still hide what's behind them.

import { CLEARLY_VISIBLE_SHARE, PARTLY_VISIBLE_MIN_PX } from './limits';

export const ITEM_MAP_TAG = 'itemMapId';
// On a mesh that is hidden everywhere except the item map: the pane that
// fills a window or doorway. A window in 3D is a hole with a photo behind
// it, and the photo isn't part of the room (HIDE_IN_STRUCTURE), so without
// the pane a window had almost no pixels and read as out of view.
export const ITEM_MAP_ONLY = 'itemMapOnly';

export type ItemMapKind = 'cabinet' | 'countertop' | 'appliance' | 'obstacle' | 'opening' | 'fixture' | 'patch' | 'wall' | 'floor' | 'ceiling';

export const itemTag = (kind: ItemMapKind, id: string): string => `${kind}:${id}`;

export function parseItemTag(tag: string): { kind: ItemMapKind; id: string } {
  const at = tag.indexOf(':');
  return { kind: tag.slice(0, at) as ItemMapKind, id: tag.slice(at + 1) };
}

// Index → colour, spread by multiplying by an odd number modulo 2^24 (which
// is reversible), so neighbouring items get very different colours and the
// saved map is readable by eye, while every colour still decodes exactly.
// Index 0 is black: nothing.
const SPREAD = 0x9e3779; // odd
const MOD = 1 << 24;
// Both below 2^24, so the product stays below 2^48: exact in a double.
const mulMod = (a: number, b: number): number => (a * b) % MOD;
const inverseOdd = (k: number): number => {
  // Newton's iteration for the inverse of an odd number modulo 2^24.
  let x = k;
  for (let i = 0; i < 5; i++) x = mulMod(x, (2 - mulMod(k, x) + MOD) % MOD);
  return x;
};
const UNSPREAD = inverseOdd(SPREAD);

export function colourForIndex(index: number): [number, number, number] {
  const v = mulMod(index, SPREAD);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function indexForColour(r: number, g: number, b: number): number {
  return mulMod((r << 16) | (g << 8) | b, UNSPREAD);
}

// RGBA pixels (top row first) → one index per pixel. A colour that decodes
// to no known item (above `count`) counts as nothing: the spec's "ignore
// colours that match no item".
export function decodeItemMap(rgba: Uint8Array | Uint8ClampedArray, count: number): Uint32Array {
  const ids = new Uint32Array(rgba.length / 4);
  for (let p = 0; p < ids.length; p++) {
    const i = indexForColour(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2]);
    ids[p] = i <= count ? i : 0;
  }
  return ids;
}

export type Visibility = 'clear' | 'partly' | 'out';

export interface ItemInView {
  tag: string;
  kind: ItemMapKind;
  id: string;
  pixels: number;
  // Share of the whole picture, 0-1.
  share: number;
  // Pixel box, inclusive; null when not drawn at all.
  box: { xMin: number; yMin: number; xMax: number; yMax: number } | null;
  // The inspectors' form (spec Step 5): [ymin, xmin, ymax, xmax], 0-1000.
  box1000: [number, number, number, number] | null;
  touchesEdge: boolean;
  visibility: Visibility;
}

export interface ItemMapSummary {
  widthPx: number;
  heightPx: number;
  // Every tagged item in the scene, including those out of view (0 pixels).
  items: ItemInView[];
}

// Spec 4.4: clear = at least 0.3% of the picture and not touching its
// edge; partly = any other item with at least 50 pixels; out = fewer.
export function visibilityOf(pixels: number, totalPixels: number, touchesEdge: boolean): Visibility {
  if (pixels >= CLEARLY_VISIBLE_SHARE * totalPixels && !touchesEdge) return 'clear';
  if (pixels >= PARTLY_VISIBLE_MIN_PX) return 'partly';
  return 'out';
}

// ids: index per pixel (decodeItemMap), top row first. tags[i - 1] is the
// tag of index i.
export function summariseItemMap(ids: Uint32Array, widthPx: number, heightPx: number, tags: string[]): ItemMapSummary {
  const n = tags.length;
  const count = new Uint32Array(n + 1);
  const xMin = new Int32Array(n + 1).fill(widthPx);
  const yMin = new Int32Array(n + 1).fill(heightPx);
  const xMax = new Int32Array(n + 1).fill(-1);
  const yMax = new Int32Array(n + 1).fill(-1);
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x++) {
      const i = ids[y * widthPx + x];
      if (i === 0 || i > n) continue;
      count[i]++;
      if (x < xMin[i]) xMin[i] = x;
      if (x > xMax[i]) xMax[i] = x;
      if (y < yMin[i]) yMin[i] = y;
      if (y > yMax[i]) yMax[i] = y;
    }
  }
  const total = widthPx * heightPx;
  const items = tags.map((tag, k): ItemInView => {
    const i = k + 1;
    const drawn = count[i] > 0;
    const box = drawn ? { xMin: xMin[i], yMin: yMin[i], xMax: xMax[i], yMax: yMax[i] } : null;
    const touchesEdge = !!box && (box.xMin === 0 || box.yMin === 0 || box.xMax === widthPx - 1 || box.yMax === heightPx - 1);
    const { kind, id } = parseItemTag(tag);
    return {
      tag,
      kind,
      id,
      pixels: count[i],
      share: count[i] / total,
      box,
      box1000: box
        ? [
            Math.round((box.yMin / heightPx) * 1000),
            Math.round((box.xMin / widthPx) * 1000),
            Math.round(((box.yMax + 1) / heightPx) * 1000),
            Math.round(((box.xMax + 1) / widthPx) * 1000),
          ]
        : null,
      touchesEdge,
      visibility: visibilityOf(count[i], total, touchesEdge),
    };
  });
  return { widthPx, heightPx, items };
}

// Where two items meet: true on a pixel whose right or lower neighbour
// belongs to something else. For drawing the map's outlines over the
// colour preview (the developer view), to see that the two line up.
export function itemMapEdges(ids: Uint32Array, widthPx: number, heightPx: number): Uint8Array {
  const edges = new Uint8Array(ids.length);
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x++) {
      const p = y * widthPx + x;
      if ((x + 1 < widthPx && ids[p + 1] !== ids[p]) || (y + 1 < heightPx && ids[p + widthPx] !== ids[p])) edges[p] = 1;
    }
  }
  return edges;
}

// Said instead of a checked picture where there's no camera to stand at
// (spec Step 2): the map needs a real camera view.
export const NEEDS_A_CAMERA = 'Stand at a camera to get a checked picture.';
