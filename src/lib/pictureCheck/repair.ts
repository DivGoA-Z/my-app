// src/lib/pictureCheck/repair.ts
//
// The repairs' pure parts (§178, docs/SELF_CHECKING_PICTURES_SPEC.md
// Step 8): the masks, the paste-back that guarantees everything outside a
// patch is the picture being improved, the seam check, restoring an area,
// and the words of each repair. Pictures here are plain RGBA arrays, so
// all of it is tested without a browser; repairImages.ts does the canvas
// work around it.
//
// Why paste back instead of trusting the model: a masked edit still
// changes pixels outside its mask a little (Step 0: 0.4 of 255 on
// average), and a model's promise to "keep everything else" is not a
// guarantee. After paste-back, outside the mask is the old picture, byte
// for byte.

import type { Fault } from './decide';
import type { Checklist } from './checklist';

export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA, top row first
}

// The item map, as Step 2 draws it: one index per pixel, and which tag
// each index is.
export interface ItemIds {
  width: number;
  height: number;
  ids: Uint32Array;
  tagIndex: Map<string, number>;
}

export const FEATHER_PX = 12; // the blend inside the grown edge
export const SEAM_RING_PX = 12;
export const SEAM_LIMIT = 10; // average difference, of 255
export const SHAPE_TOLERANCE = 0.01; // a repair of another shape is discarded

// ---- Masks ----------------------------------------------------------------

// Square dilation by r pixels, in two passes of running counts: O(pixels)
// whatever r is.
export function dilate(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  if (r <= 0) return mask.slice();
  const rows = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    let count = 0;
    const o = y * width;
    for (let x = 0; x < Math.min(r, width); x++) count += mask[o + x] ? 1 : 0;
    for (let x = 0; x < width; x++) {
      if (x + r < width && mask[o + x + r]) count++;
      if (x - r - 1 >= 0 && mask[o + x - r - 1]) count--;
      rows[o + x] = count > 0 ? 1 : 0;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < Math.min(r, height); y++) count += rows[y * width + x];
    for (let y = 0; y < height; y++) {
      if (y + r < height && rows[(y + r) * width + x]) count++;
      if (y - r - 1 >= 0 && rows[(y - r - 1) * width + x]) count--;
      out[y * width + x] = count > 0 ? 1 : 0;
    }
  }
  return out;
}

// One fault's area on a picture of width × height: the item's pixels in
// the item map, the inspector's boxes, or both (spec Step 8), grown by the
// fault's share of the picture's width. A fault with neither is no area.
export function faultMask(f: Fault, width: number, height: number, items: ItemIds | null): Uint8Array {
  const m = new Uint8Array(width * height);
  const useItem = (f.mask === 'item' || f.mask === 'item+box') && items;
  const useBoxes = f.mask === 'box' || f.mask === 'item+box' || (f.mask === 'item' && !items);
  if (useItem) {
    const wanted = new Set(f.itemIds.map((t) => items.tagIndex.get(t)).filter((i): i is number => i !== undefined));
    if (wanted.size) {
      for (let y = 0; y < height; y++) {
        const my = Math.min(items.height - 1, Math.floor((y * items.height) / height));
        for (let x = 0; x < width; x++) {
          const mx = Math.min(items.width - 1, Math.floor((x * items.width) / width));
          if (wanted.has(items.ids[my * items.width + mx])) m[y * width + x] = 1;
        }
      }
    }
  }
  if (useBoxes) {
    for (const b of f.boxes) {
      const [y0, x0, y1, x1] = [Math.floor((b[0] / 1000) * height), Math.floor((b[1] / 1000) * width), Math.ceil((b[2] / 1000) * height), Math.ceil((b[3] / 1000) * width)];
      for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) m.fill(1, y * width + Math.max(0, x0), y * width + Math.min(width, x1));
    }
  }
  return dilate(m, width, height, Math.round(f.grow * width));
}

export const union = (masks: Uint8Array[], size: number): Uint8Array => {
  const out = new Uint8Array(size);
  for (const m of masks) for (let i = 0; i < size; i++) if (m[i]) out[i] = 1;
  return out;
};
export const isEmpty = (m: Uint8Array) => !m.some((v) => v);

// ---- Paste-back ------------------------------------------------------------

// How far inside the mask each pixel is, in pixels (chamfer 3-4, /3):
// 0 outside, 1 on the edge, and so on. Used to blend over the last
// FEATHER_PX inside the grown edge.
export function insideDistance(mask: Uint8Array, width: number, height: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) d[i] = mask[i] ? INF : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? INF : d[y * width + x]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  }
  // The picture's own edge isn't a seam: a mask reaching it stays full.
  for (let i = 0; i < d.length; i++) if (d[i] >= INF) d[i] = FEATHER_PX * 3;
  for (let i = 0; i < d.length; i++) d[i] /= 3;
  return d;
}

// The picture being improved everywhere outside the mask, the repair
// inside it, blended over FEATHER_PX within the grown edge.
export function pasteBack(base: Rgba, repair: Rgba, mask: Uint8Array): Rgba {
  if (base.width !== repair.width || base.height !== repair.height) throw new Error('The repair isn’t the picture’s size.');
  const dist = insideDistance(mask, base.width, base.height);
  const out = new Uint8ClampedArray(base.data);
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const a = Math.min(1, dist[p] / FEATHER_PX);
    const i = p * 4;
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(base.data[i + c] * (1 - a) + repair.data[i + c] * a);
  }
  return { width: base.width, height: base.height, data: out };
}

// The average difference (of 255) between two pictures on a ring just
// outside an area: over SEAM_LIMIT, a visible seam is likely.
export function seamDifference(before: Rgba, repair: Rgba, area: Uint8Array): number {
  const ring = dilate(area, before.width, before.height, SEAM_RING_PX);
  let sum = 0;
  let n = 0;
  for (let p = 0; p < area.length; p++) {
    if (!ring[p] || area[p]) continue;
    const i = p * 4;
    sum += (Math.abs(before.data[i] - repair.data[i]) + Math.abs(before.data[i + 1] - repair.data[i + 1]) + Math.abs(before.data[i + 2] - repair.data[i + 2])) / 3;
    n++;
  }
  return n ? sum / n : 0;
}

// An area put back exactly as it was before the patch.
export function restore(patched: Rgba, before: Rgba, area: Uint8Array): Rgba {
  const out = new Uint8ClampedArray(patched.data);
  for (let p = 0; p < area.length; p++) {
    if (!area[p]) continue;
    const i = p * 4;
    out[i] = before.data[i];
    out[i + 1] = before.data[i + 1];
    out[i + 2] = before.data[i + 2];
    out[i + 3] = before.data[i + 3];
  }
  return { width: patched.width, height: patched.height, data: out };
}

// A repair of another size: resize it if its shape is the same (within
// 1%), else it can't be pasted back and is discarded.
export function repairFits(base: { width: number; height: number }, repair: { width: number; height: number }): 'same' | 'resize' | 'discard' {
  if (base.width === repair.width && base.height === repair.height) return 'same';
  const a = base.width / base.height;
  const b = repair.width / repair.height;
  return Math.abs(a - b) / a <= SHAPE_TOLERANCE ? 'resize' : 'discard';
}

// ---- Words ---------------------------------------------------------------

export const PATCH_OPENING = 'Change only the white areas of the mask. Keep the camera, light, shadows and everything else exactly the same.';

// What an item should be, in the words the design gives it.
function shouldBe(f: Fault, checklist: Checklist, describe: (tag: string) => string): string {
  const look = checklist.looks.find((l) => f.itemIds.some((t) => l.itemIds.includes(t)));
  return look?.words ?? f.itemIds.map(describe).join(', ');
}

// One numbered line per fault (spec Step 8).
export function patchText(faults: Fault[], checklist: Checklist, describe: (tag: string) => string): string {
  const lines = faults.map((f, i) => {
    const what = f.itemIds.length ? describe(f.itemIds[0]) : '';
    let line: string;
    switch (f.category) {
      case 'missing':
        line = `Add the ${what} here: ${shouldBe(f, checklist, describe)}.`;
        break;
      case 'extra':
      case 'text':
        line = `Remove ${f.category === 'text' ? 'the writing' : `the ${f.words.replace(/^There’s (an extra|a light the design doesn’t have:) (object: )?/, '').replace(/\.$/, '')}`}. Show the plain surface behind it, as in the layout image.`;
        break;
      case 'look':
        line = `Make this ${shouldBe(f, checklist, describe)}, as in the finish photo.`;
        break;
      case 'fit':
      case 'moved':
      case 'opening':
        line = `The ${what || 'item'} must be exactly where it is in the layout image: same width, same height${f.itemIds.some((t) => checklist.pairs.some((p) => p.upperId === t)) ? ', lined up with the hob' : ''}.`;
        break;
      case 'run':
        line = `Make these units exactly as in the layout image, left to right: ${checklist.runs.find((r) => r.itemIds.some((t) => f.itemIds.includes(t)))?.words ?? 'as shown'}.`;
        break;
      default:
        line = `Fix this: ${f.words}`;
    }
    return `${i + 1}. ${line}`;
  });
  return [PATCH_OPENING, ...lines].join('\n');
}

export const RELIGHT_OPENING = 'Keep every object, shape, size, position, colour and material exactly as it is. Change only the light, shadows and surface realism, so it looks like a real photograph.';

const SIGN_FIX: Record<string, string> = {
  designed_light_off: 'Every light in the plan that is on glows, as in the plan.',
  extra_light: 'No light glows anywhere except the lights in the plan and the daylight.',
  daylight_side: 'Daylight comes from the side the plan says.',
  burnt_out_or_black: 'Nothing is burnt out to white or lost in black; natural exposure.',
  flat_light: 'Soft shadows fall under the wall units and where objects meet the counter.',
  shadows_disagree: 'All shadows fall away from the same light.',
  light_colour: 'The light is the colour the plan says.',
  outlines: 'No drawn outlines or sketch lines.',
  plastic: 'Surfaces look like real materials, not plastic.',
  repeating_pattern: 'Wood and stone patterns don’t visibly repeat.',
  too_clean: 'Natural photographic softness, not everything perfectly sharp like a 3D render.',
  wrong_reflections: 'Reflections match what is in the room.',
};

// The relight's words: the plan, then each sign found turned into what it
// should look like, then what a rejected relight spoiled last time.
export function relightText(lightPlan: string, signs: string[], spoiled: Fault[] = []): string {
  return [
    RELIGHT_OPENING,
    lightPlan,
    ...signs.map((s) => SIGN_FIX[s]).filter(Boolean),
    ...spoiled.map((f) => `Last time: ${f.words.replace(/\.$/, '')}. Keep it exactly as it is.`),
  ]
    .filter(Boolean)
    .join(' ');
}

// Added to the original request for a redo. The rejected picture isn't
// sent: the model copies what it sees.
export function redoText(faults: Fault[]): string {
  return ['An earlier attempt was rejected for these reasons. Avoid them:', ...faults.map((f) => `- ${f.words}`)].join('\n');
}
