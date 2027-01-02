// worker/index.ts — the Cloudflare Worker in front of the app (§129).
//
// Only /api/* reaches this code (wrangler.jsonc run_worker_first); every
// other request is the static app, served by the assets layer exactly as
// before this file existed.
//
// Secrets and settings, set in the Cloudflare dashboard (Worker →
// Settings → Variables and secrets), never in the code:
//   HELP_LLM_BASE_URL   e.g. https://api.runpod.ai/v2/<endpoint-id>/openai/v1
//   HELP_LLM_MODEL      the model name RunPod serves (the Hugging Face repo)
//   HELP_LLM_API_KEY    the RunPod API key (a Secret)
//   SUPABASE_URL, SUPABASE_ANON_KEY   the same public values the app uses
//   GEMINI_API_KEY      Google AI Studio API key, for "Make image" (a Secret, §132)
//   GEMINI_IMAGE_MODEL  optional; the Gemini image model (default in renderHandler.ts)
//   GEMINI_JOB_IMAGE_MODEL  optional; Checked/Quick picture's model (§177, default in renderHandler.ts)
//   GEMINI_CHECK_MODEL  optional; the inspectors' (/api/render/check, §175) and
//                       Known problems' text model (default in knownProblemHandler.ts)
//   GEMINI_PATCH_MODEL  optional; the repairs' masked edit (/api/render/patch, §178,
//                       default in patchHandler.ts)

import guide from '../docs/chatbot/APP_GUIDE_FOR_ASSISTANT.md';
import { handleHelp, type HelpEnv } from './helpHandler';
import { handleRender, type RenderEnv } from './renderHandler';
import { handleKnownProblemRewrite, type KnownProblemEnv } from './knownProblemHandler';
import { handleCheck, type CheckEnv } from './checkHandler';
import { handlePatch, type PatchEnv } from './patchHandler';

// The Durable Object class must be exported from the Worker's entry (§135).
export { GeminiProxy } from './geminiProxy';

interface Env extends HelpEnv, RenderEnv, KnownProblemEnv, CheckEnv, PatchEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/help') return handleHelp(request, env, guide);
    if (pathname === '/api/render') return handleRender(request, env);
    if (pathname === '/api/known-problems/rewrite') return handleKnownProblemRewrite(request, env);
    if (pathname === '/api/render/check') return handleCheck(request, env);
    if (pathname === '/api/render/patch') return handlePatch(request, env);
    if (pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
