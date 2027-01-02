// The repair route (§178, spec Step 8).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PATCH_MODEL, handlePatch, imageFromPatchReply, patchRequest, tokensFromPatchReply, validatePatch, type PatchRequest } from './patchHandler';

const env = { GEMINI_API_KEY: 'g-key', SUPABASE_URL: 'https://sb.example', SUPABASE_ANON_KEY: 'anon' };
const img = { mimeType: 'image/png', data: 'iVBOR' };
const body: PatchRequest = { jobId: 'job-1', image: img, mask: img, references: [{ mimeType: 'image/jpeg', data: '/9j/' }, { mimeType: 'image/jpeg', data: '/9j/', label: 'Walnut laminate' }], text: 'Change only the white areas of the mask.\n1. Add the chimney here.' };
const ask = (b: unknown = body) => new Request('https://app/api/render/patch', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(b) });
const picture = 'P'.repeat(5000);
// Step 0's reply shape: the usage, a huge thought, then the picture.
const reply = JSON.stringify({
  id: 'v1',
  usage: { total_tokens: 5117, total_input_tokens: 2279 },
  steps: [
    { signature: 'S'.repeat(8000), type: 'thought' },
    { content: [{ data: picture, mime_type: 'image/png', type: 'image' }], type: 'model_output' },
  ],
});

afterEach(() => vi.restoreAllMocks());

const world = (gemini: () => Response, claim = () => new Response(JSON.stringify({ allowed: true }))) => {
  const recorded: Record<string, unknown>[] = [];
  const sent: unknown[] = [];
  const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) return new Response('{}');
    if (u.endsWith('/rpc/render_job_claim')) return claim();
    if (u.endsWith('/rpc/render_job_record')) {
      recorded.push(JSON.parse(init!.body as string));
      return new Response(null, { status: 204 });
    }
    sent.push(JSON.parse(init!.body as string));
    return gemini();
  });
  return { f, recorded, sent };
};

describe('the request', () => {
  it('needs a picture, a PNG mask, words, and at most 8 references', () => {
    expect(validatePatch(body)).toBe(true);
    expect(validatePatch({ ...body, mask: { mimeType: 'image/jpeg', data: 'x' } })).toBe(false);
    expect(validatePatch({ ...body, text: ' ' })).toBe(false);
    expect(validatePatch({ ...body, references: Array(9).fill(img) })).toBe(false);
    expect(validatePatch({ ...body, imageSize: '4K' })).toBe(false);
  });
  it('is Step 0’s masked edit: base, mask, then the references, then the words', () => {
    const r = patchRequest(body, DEFAULT_PATCH_MODEL) as { model: string; input: { type: string; text?: string; annotations?: { reference_type: string }[] }[]; response_format: unknown };
    expect(r.model).toBe('gemini-nano-banana-3');
    expect(r.input.slice(0, 2).map((i) => i.annotations?.[0].reference_type)).toEqual(['base_image', 'mask']);
    expect(r.input.filter((i) => i.type === 'text').map((i) => i.text?.slice(0, 20))).toEqual(['Layout image: the ro', 'Finish photo: Walnut', 'Change only the whit']);
    expect(r.response_format).toEqual({ type: 'image', mime_type: 'image/png', image_size: '2K' });
  });
});

describe('reading the 20 MB reply without parsing it', () => {
  it('finds the picture after the thought, and the tokens', () => {
    expect(imageFromPatchReply(reply)).toEqual({ mimeType: 'image/png', data: picture });
    expect(tokensFromPatchReply(reply)).toBe(5117);
  });
  it('no picture: null', () => {
    expect(imageFromPatchReply(JSON.stringify({ usage: { total_tokens: 9 }, steps: [{ signature: 'S'.repeat(8000), type: 'thought' }] }))).toBeNull();
  });
});

describe('the route', () => {
  it('claims from the job, calls the masked edit, records the picture, and passes only the picture back', async () => {
    const { recorded, f } = world(() => new Response(reply));
    const res = await handlePatch(ask(), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mimeType: 'image/png', data: picture, model: DEFAULT_PATCH_MODEL, tokens: 5117 });
    expect(f.mock.calls.some(([u]) => String(u) === 'https://generativelanguage.googleapis.com/v1beta/interactions')).toBe(true);
    expect(recorded).toEqual([{ p_job: 'job-1', p_kind: 'picture', p_tokens: 5117, p_seconds: expect.any(Number), p_model: DEFAULT_PATCH_MODEL, p_result: { image: true } }]);
  });
  it('a refused claim spends nothing', async () => {
    const { sent, recorded } = world(() => new Response(reply), () => new Response(JSON.stringify({ allowed: false, reason: 'This picture job has used all its picture calls.' })));
    const res = await handlePatch(ask(), env);
    expect(res.status).toBe(429);
    expect(sent).toEqual([]);
    expect(recorded).toEqual([]);
  });
  it('an error or no picture: 502, still recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const a = world(() => new Response(JSON.stringify({ error: { message: 'Bad mask.' } }), { status: 400 }));
    expect((await handlePatch(ask(), env)).status).toBe(502);
    expect(a.recorded[0]).toMatchObject({ p_result: { image: false } });
    vi.restoreAllMocks();
    const b = world(() => new Response(JSON.stringify({ usage: { total_tokens: 40 }, steps: [] })));
    expect((await handlePatch(ask(), env)).status).toBe(502);
    expect(b.recorded[0]).toMatchObject({ p_tokens: 40, p_result: { image: false } });
  });
  it('needs the key, a sign-in and a valid repair', async () => {
    expect((await handlePatch(ask(), {})).status).toBe(503);
    world(() => new Response(reply));
    expect((await handlePatch(ask({ ...body, text: '' }), env)).status).toBe(400);
  });
});
