// worker/patchHandler.ts
//
// One patch of a self-checking job (§178, docs/SELF_CHECKING_PICTURES_SPEC.md
// Step 8): POST /api/render/patch. The browser sends the picture being
// improved, its mask (white = may change), the colour preview and finish
// photos of the faulty items, and the words. This claims a picture call
// from the job, asks Gemini's masked edit (the interactions endpoint,
// which Step 0 found is the only real mask: a mask sent as a second
// picture to generateContent is only a hint), records what it used on the
// job, and passes the picture back.
//
// The reply is about 20 MB of text (Step 0: a 13 MB thought signature and
// a 7 MB picture), so it is never parsed whole: the picture and the small
// usage block are cut out of the text, and only the picture goes back.
// The browser then pastes it back, so everything outside the mask stays
// the old picture whatever the model did.

import { geminiFetch, type GeminiProxyNamespace } from './geminiProxy.ts';
import { rpc, signedInToken, type SupabaseEnv } from './usage.ts';

export interface PatchEnv extends SupabaseEnv {
  GEMINI_API_KEY?: string;
  GEMINI_PATCH_MODEL?: string;
  GEMINI_PROXY?: GeminiProxyNamespace;
}

// The only model the masked edit worked with on 1 Jan 2027 (Step 0).
export const DEFAULT_PATCH_MODEL = 'gemini-nano-banana-3';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_TOTAL_CHARS = 25_000_000;
const MAX_REFERENCES = 8;

interface Img {
  mimeType: string;
  data: string;
  label?: string;
}

export interface PatchRequest {
  jobId: string;
  image: Img; // the picture being improved
  mask: Img; // PNG, the same size: white = may change
  references: Img[]; // colour preview, finish photos of the faulty items
  text: string;
  imageSize?: '1K' | '2K';
}

const isImg = (i: unknown): i is Img => !!i && typeof i === 'object' && IMAGE_TYPES.has((i as Img).mimeType) && typeof (i as Img).data === 'string' && ((i as Img).label === undefined || typeof (i as Img).label === 'string');

export function validatePatch(body: unknown): body is PatchRequest {
  if (!body || typeof body !== 'object') return false;
  const b = body as Partial<PatchRequest>;
  if (typeof b.jobId !== 'string' || !b.jobId || b.jobId.length > 100) return false;
  if (!isImg(b.image) || !isImg(b.mask) || b.mask.mimeType !== 'image/png') return false;
  if (!Array.isArray(b.references) || b.references.length > MAX_REFERENCES || !b.references.every(isImg)) return false;
  if (typeof b.text !== 'string' || !b.text.trim() || b.text.length > 5000) return false;
  if (b.imageSize !== undefined && b.imageSize !== '1K' && b.imageSize !== '2K') return false;
  const chars = b.image.data.length + b.mask.data.length + b.references.reduce((s, r) => s + r.data.length, 0);
  return chars <= MAX_TOTAL_CHARS;
}

// The masked edit's request, in Step 0's form. Reference pictures come
// after the base and the mask, each said before it.
export function patchRequest(body: PatchRequest, model: string): unknown {
  const input: unknown[] = [
    { type: 'image', mime_type: body.image.mimeType, data: body.image.data, annotations: [{ type: 'image_metadata', reference_type: 'base_image' }] },
    { type: 'image', mime_type: 'image/png', data: body.mask.data, annotations: [{ type: 'image_metadata', reference_type: 'mask' }] },
  ];
  for (const r of body.references) {
    input.push({ type: 'text', text: r.label ? `Finish photo: ${r.label.slice(0, 120)}` : 'Layout image: the rough 3D preview from the same camera. Trust it for which item goes where.' });
    input.push({ type: 'image', mime_type: r.mimeType, data: r.data });
  }
  input.push({ type: 'text', text: body.text });
  return { model, input, response_format: { type: 'image', mime_type: 'image/png', image_size: body.imageSize ?? '2K' } };
}

// The LAST picture in the reply, cut out of the text. The thought before
// it is as big as the picture but sits under "signature", so the last
// "data" is the picture (a step's "type": "model_output" comes after its
// content, so it can't be used to find it). Only indexOf and short
// slices: the 20 MB is never parsed.
export function imageFromPatchReply(text: string): { mimeType: string; data: string } | null {
  const from = 0;
  const key = text.lastIndexOf('"data"');
  if (key < 0) return null;
  const open = text.indexOf('"', text.indexOf(':', key) + 1);
  const close = open < 0 ? -1 : text.indexOf('"', open + 1);
  if (close < 0 || close - open < 1000) return null;
  // The picture's mime_type sits just before or just after its data.
  const near = text.slice(Math.max(from, key - 300), key) + text.slice(close, close + 300);
  const mime = near.match(/"mime_type"\s*:\s*"([^"]+)"/)?.[1] ?? 'image/png';
  return { mimeType: IMAGE_TYPES.has(mime) ? mime : 'image/png', data: text.slice(open + 1, close) };
}

// total_tokens from the usage block, which sits before the steps.
export function tokensFromPatchReply(text: string): number {
  const m = text.slice(0, 20_000).match(/"total_tokens"\s*:\s*(\d+)/);
  return m ? Number(m[1]) : 0;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function handlePatch(request: Request, env: PatchEnv): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Use POST.' });
  if (!env.GEMINI_API_KEY) return json(503, { error: 'Picture repairs aren’t set up yet.' });
  const token = await signedInToken(request, env);
  if (!token) return json(401, { error: 'Please sign in again.' });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Bad request.' });
  }
  if (!validatePatch(body)) return json(400, { error: 'Not a picture repair.' });

  const claim = await rpc(env, token, 'render_job_claim', { p_job: body.jobId, p_kind: 'picture' }).catch(() => null);
  if (!claim?.ok) return json(claim?.status === 400 ? 404 : 503, { error: claim?.status === 400 ? 'No such picture job.' : 'The repair couldn’t be started right now.' });
  const allowed = (await claim.json().catch(() => ({}))) as { allowed?: boolean; reason?: string };
  if (allowed.allowed !== true) return json(429, { error: allowed.reason ?? 'This picture job can’t make more pictures.' });

  const model = env.GEMINI_PATCH_MODEL || DEFAULT_PATCH_MODEL;
  const started = Date.now();
  const record = async (tokens: number, image: boolean) => {
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    const r = await rpc(env, token, 'render_job_record', { p_job: body.jobId, p_kind: 'picture', p_tokens: tokens, p_seconds: seconds, p_model: model, p_result: { image } }).catch(() => null);
    if (!r?.ok) console.error('render_job_record failed', r?.status);
  };
  let upstream: Response;
  try {
    upstream = await geminiFetch(env.GEMINI_PROXY, `${GEMINI_BASE}/interactions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify(patchRequest(body, model)),
    });
  } catch {
    await record(0, false);
    return json(502, { error: 'The image service can’t be reached right now.' });
  }
  const text = await upstream.text();
  const tokens = tokensFromPatchReply(text);
  if (!upstream.ok) {
    let message = text.slice(0, 300);
    try {
      message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message;
    } catch {
      // not JSON
    }
    console.error('Gemini patch error', upstream.status, message);
    await record(tokens, false);
    return json(502, { error: `The image service returned an error (${upstream.status}): ${message}` });
  }
  const image = imageFromPatchReply(text);
  await record(tokens, !!image);
  if (!image) return json(502, { error: 'No repaired picture came back.' });
  return json(200, { ...image, model, tokens });
}
