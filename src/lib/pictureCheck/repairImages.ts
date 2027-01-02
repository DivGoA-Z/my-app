// src/lib/pictureCheck/repairImages.ts
//
// The repairs in the browser (§178, spec Step 8): pictures to pixels and
// back, the mask sent with a patch, the patch route, and paste-back with
// the seam check (the pixel rules are in repair.ts). Relight and redo go
// through /api/render like a starting picture.

import { supabase } from '../Supabaseclient';
import type { MadeRender, RenderPart } from '../renders';
import type { Fault } from './decide';
import { faultMask, isEmpty, pasteBack, repairFits, restore, SEAM_LIMIT, seamDifference, union, type ItemIds, type Rgba } from './repair';

const dataUrl = (m: { mimeType: string; data: string }) => `data:${m.mimeType};base64,${m.data}`;

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

export async function toRgba(m: { mimeType: string; data: string }, size?: { width: number; height: number }): Promise<Rgba> {
  const img = await loadImage(dataUrl(m));
  const width = size?.width ?? img.naturalWidth;
  const height = size?.height ?? img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, width, height);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

// PNG, so what paste-back kept is kept exactly (a JPEG would change the
// untouched pixels too).
export function fromRgba(p: Rgba, model: string): MadeRender {
  const canvas = document.createElement('canvas');
  canvas.width = p.width;
  canvas.height = p.height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return { mimeType: 'image/png', data: canvas.toDataURL('image/png').split(',')[1], model };
}

// White = may change, black = keep.
function maskPng(mask: Uint8Array, width: number, height: number): string {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < mask.length; p++) {
    const v = mask[p] ? 255 : 0;
    rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = v;
    rgba[p * 4 + 3] = 255;
  }
  return fromRgba({ width, height, data: rgba }, '').data;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const b = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(b.error ?? `The repair isn’t available right now (${res.status}).`);
  return b;
}

export interface PatchInputs {
  jobId: string;
  items: ItemIds | null;
  colourPreview: { mimeType: string; data: string };
  // The finish photos of these faults only (spec: "for the faulty items only").
  finishesFor: (faults: Fault[]) => { mimeType: string; data: string; label?: string }[];
  text: (faults: Fault[]) => string;
}

// One patch: the union of the faults' areas as the mask, the masked edit,
// resized if it came back another size of the same shape, pasted back,
// and any area with a visible seam restored before the check.
export async function patchPicture(before: MadeRender, faults: Fault[], inputs: PatchInputs) {
  const base = await toRgba(before);
  const { width, height } = base;
  const areas: Record<string, Uint8Array> = {};
  for (const f of faults) {
    const m = faultMask(f, width, height, inputs.items);
    if (!isEmpty(m)) areas[f.key] = m;
  }
  const placed = faults.filter((f) => areas[f.key]);
  if (!placed.length) throw new Error('None of these faults has an area to patch.');
  const mask = union(Object.values(areas), width * height);
  const reply = await post<{ mimeType: string; data: string; model: string }>('/api/render/patch', {
    jobId: inputs.jobId,
    image: { mimeType: 'image/png', data: fromRgba(base, '').data },
    mask: { mimeType: 'image/png', data: maskPng(mask, width, height) },
    references: [inputs.colourPreview, ...inputs.finishesFor(placed)].slice(0, 8),
    text: inputs.text(placed),
    imageSize: width > 1600 ? '2K' : '1K',
  });
  const probe = await loadImage(dataUrl(reply));
  const fit = repairFits(base, { width: probe.naturalWidth, height: probe.naturalHeight });
  if (fit === 'discard') throw new Error(`The repair came back another shape (${probe.naturalWidth}×${probe.naturalHeight}).`);
  const repaired = await toRgba(reply, { width, height });
  let out = pasteBack(base, repaired, mask);
  const seamed: string[] = [];
  for (const [key, area] of Object.entries(areas)) {
    if (seamDifference(base, repaired, area) > SEAM_LIMIT) {
      out = restore(out, base, area);
      seamed.push(key);
    }
  }
  return { made: fromRgba(out, reply.model), areas, seamed };
}

export async function restoreAreas(patched: MadeRender, before: MadeRender, areas: Uint8Array[]): Promise<MadeRender> {
  const p = await toRgba(patched);
  const b = await toRgba(before, p);
  return fromRgba(restore(p, b, union(areas, p.width * p.height)), patched.model);
}

// Relight: the picture, the colour preview and the words; no mask (spec
// Step 8). Made through the job like a starting picture.
export function relightParts(before: MadeRender, colourPreview: { mimeType: string; data: string }, words: string): RenderPart[] {
  return [
    { text: 'Image 1 is the photo to improve. Image 2 is a rough 3D preview of the same kitchen from the same camera.' },
    { image: { mimeType: before.mimeType, data: before.data } },
    { image: { mimeType: colourPreview.mimeType, data: colourPreview.data } },
    { text: words },
  ];
}
