// scripts/picture-check-spike.ts
//
// Step 0 of docs/SELF_CHECKING_PICTURES_SPEC.md: prove each Gemini call the
// self-checking pictures need works, and measure how long it takes and
// what it costs, before anything is built. Not part of the app.
//
//   npx tsx --env-file=.env scripts/picture-check-spike.ts <guide.png> <colour.png> <brief.json> <out-dir>
//
// Uses GEMINI_API_KEY from .env (never printed). Makes six calls: two 2K
// pictures at the same time, one masked edit, one relight, one blind
// check, one comparison. Writes the pictures and results.json to out-dir.
// Costs real money (about ₹25–40 a run).

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { BUILT_IN_PROMPT, renderParts, type RenderPart } from '../src/lib/renders.ts';
import type { RenderBrief } from '../src/lib/renderBrief.ts';

const [guidePath, colourPath, briefPath, outDir] = process.argv.slice(2);
if (!outDir) throw new Error('Usage: picture-check-spike.ts <guide.png> <colour.png> <brief.json> <out-dir>');
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) throw new Error('GEMINI_API_KEY is not in .env');
fs.mkdirSync(outDir, { recursive: true });

const IMAGE_MODEL = process.env.GEMINI_CHECKED_IMAGE_MODEL || 'gemini-nano-banana-3';
const CHECK_MODEL = process.env.GEMINI_CHECK_MODEL || 'gemini-3.8-flash';
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const INR_PER_USD = 90;

// US$ per million tokens, from Google's pricing page (read 1 Jan 2027).
// Image output tokens are priced apart from text and thinking.
const PRICES: Record<string, { input: number; text: number; image: number }> = {
  'gemini-nano-banana-3': { input: 1.5, text: 7.5, image: 30 },
  'gemini-nano-banana-2.1': { input: 1.5, text: 7.5, image: 30 },
  'gemini-3-pro-image': { input: 2, text: 12, image: 120 },
  'gemini-3.8-flash': { input: 0.75, text: 3.75, image: 0 },
  'gemini-helium': { input: 1.5, text: 7.5, image: 0 },
};

type Usage = { input: number; textOut: number; imageOut: number; total: number };
type CallResult = { name: string; model: string; endpoint: string; ok: boolean; seconds: number; usage: Usage; usd: number; inr: number; note: string; file?: string };
const results: CallResult[] = [];

const b64 = (file: string) => fs.readFileSync(file).toString('base64');
const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8')) as RenderBrief;
const guide = b64(guidePath);
const colour = b64(colourPath);

function cost(model: string, u: Usage) {
  const p = PRICES[model] ?? { input: 0, text: 0, image: 0 };
  const usd = (u.input * p.input + u.textOut * p.text + u.imageOut * p.image) / 1e6;
  return { usd: +usd.toFixed(4), inr: +(usd * INR_PER_USD).toFixed(2) };
}

// generateContent's usageMetadata: image output tokens are listed by
// modality; everything else in the output (text, thinking) is text.
function usageOf(meta: Record<string, unknown> | undefined): Usage {
  const m = (meta ?? {}) as { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number; candidatesTokensDetails?: { modality: string; tokenCount: number }[] };
  const imageOut = (m.candidatesTokensDetails ?? []).filter((d) => d.modality === 'IMAGE').reduce((s, d) => s + d.tokenCount, 0);
  const out = (m.candidatesTokenCount ?? 0) + (m.thoughtsTokenCount ?? 0);
  return { input: m.promptTokenCount ?? 0, textOut: out - imageOut, imageOut, total: m.totalTokenCount ?? 0 };
}

const toGemini = (parts: RenderPart[]) => parts.map((p) => ('text' in p ? { text: p.text } : { inline_data: { mime_type: p.image.mimeType, data: p.image.data } }));

async function post(url: string, body: unknown) {
  const t0 = performance.now();
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY! }, body: JSON.stringify(body) });
  const text = await r.text();
  const seconds = +((performance.now() - t0) / 1000).toFixed(1);
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  const error = r.ok ? '' : `${r.status}: ${(json.error as { message?: string })?.message ?? text.slice(0, 300)}`;
  return { ok: r.ok, seconds, json, error };
}

// One picture from generateContent, saved as <name>.png.
async function imageCall(name: string, parts: RenderPart[]): Promise<CallResult> {
  const endpoint = `generateContent (${IMAGE_MODEL})`;
  const { ok, seconds, json, error } = await post(`${BASE}/models/${IMAGE_MODEL}:generateContent`, {
    contents: [{ role: 'user', parts: toGemini(parts) }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9', imageSize: '2K' } },
  });
  const usage = usageOf(json.usageMetadata as Record<string, unknown>);
  const cand = (json.candidates as { content?: { parts?: { inlineData?: { data: string }; text?: string }[] }; finishReason?: string }[] | undefined)?.[0];
  const img = cand?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
  let file: string | undefined;
  if (img) fs.writeFileSync((file = path.join(outDir, `${name}.png`)), Buffer.from(img, 'base64'));
  const said = cand?.content?.parts?.map((p) => p.text).filter(Boolean).join(' ') ?? '';
  const note = error || (img ? said.slice(0, 200) : `no image (finish: ${cand?.finishReason ?? '?'}) ${said.slice(0, 200)}`);
  return { name, model: IMAGE_MODEL, endpoint, ok: ok && !!img, seconds, usage, ...cost(IMAGE_MODEL, usage), note, file };
}

const s = (x: string) => ({ type: 'string', description: x });
const box = { type: 'array', items: { type: 'integer' }, description: '[ymin, xmin, ymax, xmax], 0-1000, on the full picture' };
const KINDS = ['chimney', 'hob', 'sink', 'tap', 'fridge', 'oven', 'microwave', 'dishwasher', 'window', 'door', 'pendant_light', 'ceiling_spot', 'light_strip', 'stool', 'island', 'tall_unit', 'wall_cabinet', 'base_cabinet', 'other'];

async function textCall(name: string, parts: RenderPart[], schema: unknown): Promise<CallResult & { answer?: unknown }> {
  const { ok, seconds, json, error } = await post(`${BASE}/models/${CHECK_MODEL}:generateContent`, {
    contents: [{ role: 'user', parts: toGemini(parts) }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseJsonSchema: schema },
  });
  const usage = usageOf(json.usageMetadata as Record<string, unknown>);
  const text = (json.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined)?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    // reported below
  }
  const file = path.join(outDir, `${name}.json`);
  fs.writeFileSync(file, answer ? JSON.stringify(answer, null, 2) : text);
  const note = error || (answer ? 'valid JSON' : `reply was not JSON: ${text.slice(0, 200)}`);
  return { name, model: CHECK_MODEL, endpoint: `generateContent (${CHECK_MODEL})`, ok: ok && !!answer, seconds, usage, ...cost(CHECK_MODEL, usage), note, file, answer };
}

// The picture at long side 1,536 px plus four overlapping corner crops
// (60% each, long side 1,024 px), all JPEG, as the inspectors will get.
async function inspectorImages(png: string): Promise<RenderPart[]> {
  const img = sharp(png);
  const { width = 0, height = 0 } = await img.metadata();
  const jpeg = async (s: sharp.Sharp, long: number) =>
    (await s.resize(width >= height ? { width: long } : { height: long }).jpeg({ quality: 88 }).toBuffer()).toString('base64');
  const parts: RenderPart[] = [{ text: 'Image 1:' }, { image: { mimeType: 'image/jpeg', data: await jpeg(sharp(png), 1536) } }];
  const cw = Math.round(width * 0.6);
  const ch = Math.round(height * 0.6);
  const corners = [[0, 0], [width - cw, 0], [0, height - ch], [width - cw, height - ch]];
  for (const [i, [left, top]] of corners.entries()) {
    parts.push({ text: `Image ${i + 2}:` }, { image: { mimeType: 'image/jpeg', data: await jpeg(sharp(png).extract({ left, top, width: cw, height: ch }), 1024) } });
  }
  return parts;
}

// ---- 1 & 2: two starting pictures at the same time --------------------
// Labelled with the file names the brief's referenceImages use, as the app
// does (the first run, on 1 Jan 2027, labelled them "kitchen-guide.png").
const refs = (brief as { referenceImages?: { kind: string; file: string }[] }).referenceImages ?? [];
const images = [
  { file: refs.find((r) => r.kind === 'line-render')?.file ?? 'kitchen-guide.png', mimeType: 'image/png' as const, data: guide },
  { file: refs.find((r) => r.kind === 'colour-render')?.file ?? 'kitchen-colour.png', mimeType: 'image/png' as const, data: colour },
];
const startParts = renderParts(brief, images, BUILT_IN_PROMPT);
console.log(`Models: pictures ${IMAGE_MODEL}, checks ${CHECK_MODEL}. Making two pictures…`);
const t0 = performance.now();
const [a, b] = await Promise.all([imageCall('1-start-a', startParts), imageCall('2-start-b', startParts)]);
const bothSeconds = +((performance.now() - t0) / 1000).toFixed(1);
results.push(a, b);
for (const r of [a, b]) console.log(`${r.name}: ${r.ok ? 'OK' : 'FAILED'} ${r.seconds}s ₹${r.inr} ${r.note}`);
const base = a.file ?? b.file;
if (!base) {
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ results, bothSeconds }, null, 2));
  throw new Error('No starting picture came back; stopping before the edits.');
}
const { width: W = 0, height: H = 0 } = await sharp(base).metadata();

// ---- 3: masked edit (the interactions endpoint, per Google's docs) -----
// A made-up fault area: the middle of the counter, below the wall units.
// White = may change.
const rect = { left: Math.round(W * 0.38), top: Math.round(H * 0.5), width: Math.round(W * 0.22), height: Math.round(H * 0.2) };
const maskPng = await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } })
  .composite([{ input: await sharp({ create: { width: rect.width, height: rect.height, channels: 3, background: '#fff' } }).png().toBuffer(), left: rect.left, top: rect.top }])
  .png()
  .toBuffer();
fs.writeFileSync(path.join(outDir, '3-mask.png'), maskPng);
const basePng = fs.readFileSync(base);
const editText = 'Change only the white areas of the mask. Keep the camera, light, shadows and everything else exactly the same. 1. Add a small potted green herb standing on the countertop here.';
console.log('Masked edit…');
const m = await post(`${BASE}/interactions`, {
  model: IMAGE_MODEL,
  input: [
    { type: 'image', mime_type: 'image/png', data: basePng.toString('base64'), annotations: [{ type: 'image_metadata', reference_type: 'base_image' }] },
    { type: 'image', mime_type: 'image/png', data: maskPng.toString('base64'), annotations: [{ type: 'image_metadata', reference_type: 'mask' }] },
    { type: 'text', text: editText },
  ],
  response_format: { type: 'image', mime_type: 'image/png', image_size: '2K' },
});
fs.writeFileSync(path.join(outDir, '3-masked-edit-reply-shape.json'), JSON.stringify(m.json, (k, v) => (typeof v === 'string' && v.length > 200 ? `<${v.length} chars>` : v), 2));
// Find the image and the usage wherever the reply keeps them.
function findImage(o: unknown): string | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const r = o as Record<string, unknown>;
  if (typeof r.data === 'string' && r.data.length > 10000) return r.data;
  for (const v of Object.values(r)) {
    const f = findImage(v);
    if (f) return f;
  }
  return undefined;
}
const mu = (m.json.usage ?? {}) as Record<string, number>;
const maskUsage: Usage = {
  input: mu.total_input_tokens ?? mu.input_tokens ?? 0,
  textOut: (mu.total_thought_tokens ?? 0) + Math.max(0, (mu.total_output_tokens ?? 0) - (mu.total_image_output_tokens ?? mu.total_output_tokens ?? 0)),
  imageOut: mu.total_image_output_tokens ?? mu.total_output_tokens ?? mu.output_tokens ?? 0,
  total: mu.total_tokens ?? 0,
};
const maskImg = findImage(m.json);
let maskResult: CallResult;
if (m.ok && maskImg) {
  const file = path.join(outDir, '3-masked-edit.png');
  fs.writeFileSync(file, Buffer.from(maskImg, 'base64'));
  // How much changed OUTSIDE the mask (0 = untouched, of 255).
  const size = await sharp(file).metadata();
  let note = `reply ${size.width}×${size.height}`;
  if (size.width === W && size.height === H) {
    const [x, y, k] = await Promise.all([sharp(base).removeAlpha().raw().toBuffer(), sharp(file).removeAlpha().raw().toBuffer(), sharp(maskPng).removeAlpha().raw().toBuffer()]);
    let outside = 0, outsideN = 0, inside = 0, insideN = 0;
    for (let i = 0; i < x.length; i++) {
      const d = Math.abs(x[i] - y[i]);
      if (k[i] > 127) {
        inside += d;
        insideN++;
      } else {
        outside += d;
        outsideN++;
      }
    }
    note += `; average change outside the mask ${(outside / outsideN).toFixed(1)}/255, inside ${(inside / insideN).toFixed(1)}/255`;
  }
  maskResult = { name: '3-masked-edit', model: IMAGE_MODEL, endpoint: 'interactions (hard mask)', ok: true, seconds: m.seconds, usage: maskUsage, ...cost(IMAGE_MODEL, maskUsage), note, file };
} else {
  // Google's docs name this route; if it refuses, fall back to an
  // ordinary edit with the mask sent as a second picture (spec Step 0).
  console.log(`Masked route failed (${m.error || 'no image'}); trying an ordinary edit.`);
  const r = await imageCall('3-masked-edit', [
    { text: 'Image 1 is a photo. Image 2 is a mask of the same size: white = the only area you may change, black = keep exactly.' },
    { image: { mimeType: 'image/png', data: basePng.toString('base64') } },
    { image: { mimeType: 'image/png', data: maskPng.toString('base64') } },
    { text: editText },
  ]);
  maskResult = { ...r, endpoint: `${r.endpoint}, fallback after interactions failed: ${m.error || 'no image'}` };
}
results.push(maskResult);
console.log(`3-masked-edit: ${maskResult.ok ? 'OK' : 'FAILED'} ${maskResult.seconds}s ₹${maskResult.inr} ${maskResult.note}`);

// ---- 4: whole-picture relight ------------------------------------------
// A stand-in for Step 4's light plan, from the brief. "Fixtures off"
// switches every fixture off whatever its own flag says.
const lighting = brief.lighting as { mode?: string; fixtures?: { kind: string; on: boolean; colourTempK?: number }[] };
const fixturesOff = /off/i.test(lighting.mode ?? '');
const lightsOn = fixturesOff ? [] : (lighting.fixtures ?? []).filter((f) => f.on).map((f) => `${f.kind}${f.colourTempK ? ` (${f.colourTempK} K)` : ''}`);
const windows = (brief.openings as { kind: string; wall: string }[]).filter((o) => o.kind === 'Window');
const lightPlan = [
  lightsOn.length ? `Lights that are on: ${lightsOn.join(', ')}.` : 'All light fittings are switched off.',
  windows.length ? `Daylight comes in through the window on the ${windows.map((w) => w.wall).join(' and ')} wall.` : 'No window is in this room.',
].join(' ');
console.log('Relight…');
const relight = await imageCall('4-relight', [
  { text: 'Image 1 is the photo to improve. Image 2 is a rough 3D preview of the same kitchen from the same camera.' },
  { image: { mimeType: 'image/png', data: basePng.toString('base64') } },
  { image: { mimeType: 'image/png', data: colour } },
  { text: `Keep every object, shape, size, position, colour and material exactly as it is. Change only the light, shadows and surface realism, so it looks like a real photograph. ${lightPlan} Soft shadows fall under the wall units and where objects meet the counter.` },
]);
results.push(relight);
console.log(`4-relight: ${relight.ok ? 'OK' : 'FAILED'} ${relight.seconds}s ₹${relight.inr} ${relight.note}`);

// ---- 5 & 6: the two inspectors, on picture A, at the same time ---------
const shots = await inspectorImages(base);
const blindSchema = {
  type: 'object',
  properties: {
    objects: { type: 'array', items: { type: 'object', properties: { what: s('what it is'), kind: { type: 'string', enum: KINDS }, box, sure: { type: 'boolean' } }, required: ['what', 'kind', 'box', 'sure'] } },
    counts: { type: 'array', items: { type: 'object', properties: { kind: { type: 'string', enum: KINDS }, count: { type: 'integer' } }, required: ['kind', 'count'] } },
    other_objects: { type: 'array', items: { type: 'object', properties: { what: s(''), box, sure: { type: 'boolean' } }, required: ['what', 'box', 'sure'] } },
    text_seen: { type: 'array', items: { type: 'object', properties: { text: s(''), box }, required: ['text', 'box'] } },
    light_sources: { type: 'array', items: { type: 'object', properties: { what: s(''), on: { type: 'boolean' }, box, sure: { type: 'boolean' } }, required: ['what', 'on', 'box', 'sure'] } },
    light_signs: { type: 'array', items: { type: 'object', properties: { sign: { type: 'string', enum: ['burnt_out_or_black', 'flat_light', 'shadows_disagree'] }, present: { type: 'boolean' }, where: s('') }, required: ['sign', 'present', 'where'] } },
    broken_shapes: { type: 'array', items: { type: 'object', properties: { what: s(''), box, sure: { type: 'boolean' } }, required: ['what', 'box', 'sure'] } },
    fake_signs: { type: 'array', items: { type: 'object', properties: { sign: { type: 'string', enum: ['outlines', 'plastic', 'repeating_pattern', 'too_clean', 'wrong_reflections'] }, present: { type: 'boolean' }, where: s('') }, required: ['sign', 'present', 'where'] } },
  },
  required: ['objects', 'counts', 'other_objects', 'text_seen', 'light_sources', 'light_signs', 'broken_shapes', 'fake_signs'],
  propertyOrdering: ['objects', 'counts', 'other_objects', 'text_seen', 'light_sources', 'light_signs', 'broken_shapes', 'fake_signs'],
};
const blindPrompt =
  'You are checking a photo of a kitchen. Image 1 is the whole photo. Images 2–5 are zoomed-in corners of the same photo, so the same object can appear in several; count it once. Report only what you can actually see. Do not guess what a kitchen ought to contain. First list every separate object. Then fill in the counts. Use sure=false when an object is unclear, hidden or cut off.';

const tri = (...v: string[]) => ({ type: 'string', enum: v });
const compareSchema = {
  type: 'object',
  properties: {
    layout_same: tri('yes', 'no', 'cannot_tell'),
    items: { type: 'array', items: { type: 'object', properties: { itemId: s(''), present: tri('yes', 'no', 'cannot_tell'), fit: tri('right', 'wrong', 'cannot_tell'), fit_why: s('') }, required: ['itemId', 'present', 'fit', 'fit_why'] } },
    runs: { type: 'array', items: { type: 'object', properties: { wall: s(''), seen_left_to_right: s(''), verdict: tri('same', 'different', 'cannot_tell') }, required: ['wall', 'seen_left_to_right', 'verdict'] } },
    looks: { type: 'array', items: { type: 'object', properties: { id: s(''), seen: s(''), verdict: tri('match', 'near', 'different', 'cannot_tell') }, required: ['id', 'seen', 'verdict'] } },
    light: { type: 'object', properties: { seen: s(''), daylight_side: tri('match', 'different', 'cannot_tell'), colour: tri('match', 'different', 'cannot_tell') }, required: ['seen', 'daylight_side', 'colour'] },
    known_problems: { type: 'array', items: { type: 'object', properties: { id: s(''), seen: s(''), present: tri('yes', 'no', 'cannot_tell'), box }, required: ['id', 'seen', 'present', 'box'] } },
  },
  required: ['layout_same', 'items', 'runs', 'looks', 'light', 'known_problems'],
  propertyOrdering: ['layout_same', 'items', 'runs', 'looks', 'light', 'known_problems'],
};
// A hand-written stand-in for Step 4's checklist, from this brief.
const cab = brief.cabinets as { type: string; against?: { wall: string }; finish?: { name: string; colourName?: string } }[];
const itemsList = [
  ...cab.map((c, i) => `cab-${i + 1}: ${c.type} on the ${c.against?.wall ?? '?'} wall`),
  ...(brief.appliances as { type: string; appearance?: string }[]).map((a, i) => `app-${i + 1}: ${a.type}, ${a.appearance ?? ''}`),
  ...(brief.openings as { kind: string; wall: string }[]).map((o, i) => `open-${i + 1}: ${o.kind} on the ${o.wall} wall`),
];
const finishes = [...new Set(cab.map((c) => `${c.finish?.name} (${c.finish?.colourName ?? ''})`))];
const comparePrompt = `Image 1 is a photo that should show the kitchen in image 2. Image 2 is a rough 3D preview from the same camera: trust it for which item goes where, not for realism. For each line, first write what you see in the photo, then judge it. Ordinary changes from lighting and shadow are a match. Use "different" only when a customer would notice. Use "cannot_tell" when you can't see it well enough. For each appliance, look at its edges: does it sit flush with its neighbours, at the right size, resting on something? For each known problem, say whether you can actually see it in the photo.

Items (itemId: what): ${itemsList.join('; ')}
Runs: each wall's base and wall units, left to right.
Looks: cabinet-fronts: ${finishes.join(' / ')}; countertop: ${(brief.countertop as { finish: { name: string } }).finish.name}; floor: ${(brief.room as { floor: { name: string } }).floor.name}.
Light plan: ${lightPlan}
Known problems:
kp-1: Compared with the layout image, is any appliance, cabinet or fitting absent, repeated or added?
kp-2: Look at the chimney and the hob below it. Is the chimney shifted sideways, or wider or narrower, compared with the layout image?
kp-3: Look at the edges of each appliance. Does any float, overlap its neighbour or show a gap that the layout image doesn't have?
kp-4: Look under the wall units and where objects touch the counter. Are soft shadows absent, or do shadows fall in conflicting directions?${windows.length ? '\nkp-5: Is the window wider, narrower, taller, shorter or in a different place than in the layout image?' : ''}`;

console.log('Two inspectors…');
const [blind, compare] = await Promise.all([
  textCall('5-blind-check', [{ text: blindPrompt }, ...shots], blindSchema),
  textCall('6-compare', [{ text: comparePrompt }, { text: 'Image 1:' }, shots[1], { text: 'Image 2:' }, { image: { mimeType: 'image/png', data: colour } }], compareSchema),
]);
results.push(blind, compare);
for (const r of [blind, compare]) console.log(`${r.name}: ${r.ok ? 'OK' : 'FAILED'} ${r.seconds}s ₹${r.inr} ${r.note}`);

const total = results.reduce((t, r) => ({ usd: t.usd + r.usd, inr: t.inr + r.inr, tokens: t.tokens + r.usage.total }), { usd: 0, inr: 0, tokens: 0 });
fs.writeFileSync(
  path.join(outDir, 'results.json'),
  JSON.stringify({ imageModel: IMAGE_MODEL, checkModel: CHECK_MODEL, pictureSize: `${W}×${H}`, bothStartsSeconds: bothSeconds, results: results.map(({ ...r }) => ({ ...r, answer: undefined })), total }, null, 2)
);
console.log(`Total: ₹${total.inr.toFixed(2)} ($${total.usd.toFixed(3)}), ${total.tokens} tokens.`);
