// "Make image" relay (§132).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_IMAGE_MODEL, DEFAULT_JOB_IMAGE_MODEL, geminiRequest, handleRender, usageFromGeminiReply, validateRenderBody } from './renderHandler';

const env = { GEMINI_API_KEY: 'g-key', SUPABASE_URL: 'https://sb.example', SUPABASE_ANON_KEY: 'anon' };
const body = { parts: [{ text: 'Make the kitchen photo.' }, { image: { mimeType: 'image/png', data: 'iVBOR' } }], aspectRatio: '16:9' };
const ask = (b: unknown = body, headers: Record<string, string> = { authorization: 'Bearer user-token' }) =>
  new Request('https://app/api/render', { method: 'POST', headers, body: JSON.stringify(b) });
const geminiReply = JSON.stringify({
  candidates: [{ content: { parts: [{ text: 'Here it is.' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }] } }],
  usageMetadata: { promptTokenCount: 1800, candidatesTokenCount: 1290, totalTokenCount: 3090 },
});

afterEach(() => vi.restoreAllMocks());

const world = (gemini: () => Response, allowed = true) => {
  const recorded: unknown[] = [];
  const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) return new Response('{}', { status: 200 });
    if (u.endsWith('/rpc/usage_check')) return new Response(JSON.stringify(allowed ? { allowed: true } : { allowed: false, reason: 'All 20 images used today.' }));
    if (u.endsWith('/rpc/usage_record')) {
      recorded.push(JSON.parse(init!.body as string));
      return new Response('', { status: 204 });
    }
    return gemini();
  });
  return { f, recorded };
};

describe('the request', () => {
  it('accepts text with images, and refuses anything else', () => {
    expect(validateRenderBody(body)).toBe(true);
    expect(validateRenderBody({ parts: [] })).toBe(false);
    expect(validateRenderBody({ parts: [{ image: { mimeType: 'image/png', data: 'x' } }] })).toBe(false); // no text
    expect(validateRenderBody({ parts: [{ text: 'a' }, { image: { mimeType: 'image/gif', data: 'x' } }] })).toBe(false);
    expect(validateRenderBody({ ...body, aspectRatio: '7:3' })).toBe(false);
    expect(validateRenderBody({ parts: [{ text: 'a' }, ...Array.from({ length: 15 }, () => ({ image: { mimeType: 'image/png', data: 'x' } }))] })).toBe(false);
  });

  it('becomes a Gemini request asking for an image, in order', () => {
    expect(geminiRequest(body)).toEqual({
      contents: [{ role: 'user', parts: [{ text: 'Make the kitchen photo.' }, { inline_data: { mime_type: 'image/png', data: 'iVBOR' } }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9' } },
    });
  });
});

describe('reading the reply without parsing the image', () => {
  it('finds the usage block at the end, and whether an image came back', () => {
    expect(usageFromGeminiReply(geminiReply)).toEqual({ tokens: 3090, images: 1 });
    expect(usageFromGeminiReply('{"candidates":[{"finishReason":"SAFETY"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":0}}')).toEqual({ tokens: 10, images: 0 });
    expect(usageFromGeminiReply('not json')).toEqual({ tokens: 0, images: 0 });
  });
});

describe('the relay', () => {
  it('needs the key, a sign-in, and something to draw', async () => {
    expect((await handleRender(ask(), {})).status).toBe(503);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }));
    expect((await handleRender(ask(), env)).status).toBe(401);
    expect((await handleRender(ask(body, {}), env)).status).toBe(401);
  });

  it('refuses over the limit without calling Gemini', async () => {
    const { f, recorded } = world(() => {
      throw new Error('Gemini must not be called');
    }, false);
    const res = await handleRender(ask(), env);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe('All 20 images used today.');
    expect(f.mock.calls.some(([u]) => String(u).includes('googleapis'))).toBe(false);
    expect(recorded).toEqual([]);
  });

  it('calls Gemini with the key and model, passes the reply back, and records one image', async () => {
    const { f, recorded } = world(() => new Response(geminiReply));
    const res = await handleRender(ask(), env);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(geminiReply);
    const [url, init] = f.mock.calls.find(([u]) => String(u).includes('googleapis'))!;
    expect(String(url)).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_IMAGE_MODEL}:generateContent`);
    expect((init!.headers as Record<string, string>)['x-goog-api-key']).toBe('g-key');
    expect(recorded).toEqual([{ p_kind: 'image', p_images: 1, p_tokens: 3090, p_model: DEFAULT_IMAGE_MODEL }]);
  });

  it('uses the configured model', async () => {
    const { f } = world(() => new Response(geminiReply));
    await handleRender(ask(), { ...env, GEMINI_IMAGE_MODEL: 'gemini-2.5-flash-image' });
    expect(f.mock.calls.some(([u]) => String(u).includes('/models/gemini-2.5-flash-image:generateContent'))).toBe(true);
  });

  it('shows Google’s error message, never the key, and records nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { recorded } = world(() => new Response(JSON.stringify({ error: { message: 'API key not valid.' } }), { status: 400 }));
    const res = await handleRender(ask(), env);
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toMatch(/API key not valid/);
    expect(text).not.toMatch(/g-key/);
    expect(recorded).toEqual([]);
  });
});

// §177: a picture of a self-checking job.
describe('a picture in a job', () => {
  const jobWorld = (gemini: () => Response, claim: () => Response = () => new Response(JSON.stringify({ allowed: true }))) => {
    const record: Record<string, unknown>[] = [];
    const usage: unknown[] = [];
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const u = String(url);
      if (u.endsWith('/auth/v1/user')) return new Response('{}');
      if (u.endsWith('/rpc/usage_check') || u.endsWith('/rpc/usage_record')) {
        usage.push(u);
        return new Response(JSON.stringify({ allowed: true }));
      }
      if (u.endsWith('/rpc/render_job_claim')) return claim();
      if (u.endsWith('/rpc/render_job_record')) {
        record.push(JSON.parse(init!.body as string));
        return new Response(null, { status: 204 });
      }
      return gemini();
    });
    return { f, record, usage };
  };
  const inJob = { ...body, jobId: 'job-1' };

  it('claims from the job, not the picture limit, and records on the job that a picture came back', async () => {
    const { record, usage } = jobWorld(() => new Response(geminiReply));
    const res = await handleRender(ask(inJob), env);
    expect(res.status).toBe(200);
    expect(usage).toEqual([]);
    expect(record).toEqual([{ p_job: 'job-1', p_kind: 'picture', p_tokens: 3090, p_seconds: expect.any(Number), p_model: DEFAULT_JOB_IMAGE_MODEL, p_result: { image: true } }]);
  });
  it('uses the job’s own model, whatever Make image uses', async () => {
    const { f } = jobWorld(() => new Response(geminiReply));
    await handleRender(ask(inJob), { ...env, GEMINI_IMAGE_MODEL: 'gemini-2.5-flash-image' });
    expect(f.mock.calls.some(([u]) => String(u).includes(`/models/${DEFAULT_JOB_IMAGE_MODEL}:generateContent`))).toBe(true);
    vi.restoreAllMocks();
    const g = jobWorld(() => new Response(geminiReply));
    await handleRender(ask(inJob), { ...env, GEMINI_JOB_IMAGE_MODEL: 'gemini-3-pro-image' });
    expect(g.f.mock.calls.some(([u]) => String(u).includes('/models/gemini-3-pro-image:generateContent'))).toBe(true);
  });
  it('a refused claim spends nothing', async () => {
    const { f, record } = jobWorld(
      () => {
        throw new Error('Gemini must not be called');
      },
      () => new Response(JSON.stringify({ allowed: false, reason: 'This picture job has used all its picture calls.' }))
    );
    const res = await handleRender(ask(inJob), env);
    expect(res.status).toBe(429);
    expect(f.mock.calls.some(([u]) => String(u).includes('googleapis'))).toBe(false);
    expect(record).toEqual([]);
  });
  it('no picture back, or an error: still recorded on the job, as no picture', async () => {
    const blocked = JSON.stringify({ promptFeedback: { blockReason: 'OTHER' }, usageMetadata: { totalTokenCount: 900 } });
    const a = jobWorld(() => new Response(blocked));
    expect((await handleRender(ask(inJob), env)).status).toBe(200);
    expect(a.record[0]).toMatchObject({ p_tokens: 900, p_result: { image: false } });
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const b = jobWorld(() => new Response(JSON.stringify({ error: { message: 'Overloaded.' } }), { status: 503 }));
    expect((await handleRender(ask(inJob), env)).status).toBe(502);
    expect(b.record[0]).toMatchObject({ p_tokens: 0, p_result: { image: false } });
  });
  it('a bad job id is refused', () => {
    expect(validateRenderBody({ ...body, jobId: '' })).toBe(false);
    expect(validateRenderBody({ ...body, jobId: 42 })).toBe(false);
    expect(validateRenderBody(inJob)).toBe(true);
  });
});
