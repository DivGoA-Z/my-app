// src/lib/pictureCheck/runInspectors.ts
//
// Running the two inspectors on one picture (§175, spec Step 5), in the
// browser: cut the picture and its four corners, send both inspectors at
// the same time (worker/checkHandler.ts claims each from the job and saves
// its answer there), and clean what comes back against the checklist.
//
// A failed inspector is reported, not hidden: Step 7 decides what that
// means ("Not checked" unless both answered).

import { supabase } from '../Supabaseclient';
import {
  cleanBlindAnswer,
  cleanCompareAnswer,
  compareContext,
  cornerCrops,
  CROP_LONG_SIDE,
  PICTURE_LONG_SIDE,
  type BlindAnswer,
  type CompareAnswer,
  type InspectorKind,
} from './inspectors';
import type { Checklist } from './checklist';

export interface CheckImage {
  mimeType: 'image/jpeg' | 'image/png';
  data: string;
  label?: string;
}

// A picture (data: or blob: URL) → the whole, long side 1,536 px, and the
// four overlapping corners, long side 1,024 px, all JPEG.
export async function inspectorPictures(url: string): Promise<{ picture: CheckImage; corners: CheckImage[] }> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const jpeg = (sx: number, sy: number, sw: number, sh: number, longSide: number): CheckImage => {
    const scale = Math.min(1, longSide / Math.max(sw, sh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(sw * scale);
    canvas.height = Math.round(sh * scale);
    canvas.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.88).split(',')[1] };
  };
  return {
    picture: jpeg(0, 0, W, H, PICTURE_LONG_SIDE),
    corners: cornerCrops(W, H).map((c) => jpeg(c.left, c.top, c.width, c.height, CROP_LONG_SIDE)),
  };
}

type Attempt = 'start-a' | 'start-b' | 'turn-1' | 'turn-2' | 'turn-2-light';
type Reply = { ok: true; answer: unknown; seconds: number; tokens: number } | { ok: false; error: string; status: number };

async function callInspector(body: { jobId: string; inspector: InspectorKind; attempt: Attempt; images: CheckImage[]; context?: string }): Promise<Reply> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  try {
    const res = await fetch('/api/render/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    const b = (await res.json().catch(() => ({}))) as { answer?: unknown; seconds?: number; tokens?: number; error?: string };
    if (!res.ok) return { ok: false, error: b.error ?? `The check isn’t available right now (${res.status}).`, status: res.status };
    return { ok: true, answer: b.answer, seconds: b.seconds ?? 0, tokens: b.tokens ?? 0 };
  } catch {
    return { ok: false, error: 'The check couldn’t be reached.', status: 0 };
  }
}

export interface PictureCheck {
  blind: BlindAnswer | null;
  compare: CompareAnswer | null;
  // Why an inspector gave no answer, if one didn't.
  errors: Partial<Record<InspectorKind, string>>;
}

// Both inspectors on one picture, at the same time.
export async function checkPicture(args: {
  jobId: string;
  attempt: Attempt;
  pictureUrl: string;
  colourPreview: CheckImage;
  finishPhotos: CheckImage[]; // at most 6, each labelled
  checklist: Checklist;
  describe: (tag: string) => string;
}): Promise<PictureCheck> {
  const { picture, corners } = await inspectorPictures(args.pictureUrl);
  const [b, c] = await Promise.all([
    callInspector({ jobId: args.jobId, inspector: 'blind', attempt: args.attempt, images: [picture, ...corners] }),
    callInspector({
      jobId: args.jobId,
      inspector: 'compare',
      attempt: args.attempt,
      images: [picture, args.colourPreview, ...corners, ...args.finishPhotos.slice(0, 6)],
      context: compareContext(args.checklist, args.describe),
    }),
  ]);
  const blind = b.ok ? cleanBlindAnswer(b.answer) : null;
  const compare = c.ok ? cleanCompareAnswer(c.answer, args.checklist) : null;
  const errors: PictureCheck['errors'] = {};
  if (!blind) errors.blind = b.ok ? 'The answer couldn’t be read.' : b.error;
  if (!compare) errors.compare = c.ok ? 'The answer couldn’t be read.' : c.error;
  return { blind, compare, errors };
}
