// src/lib/pictureCheck/runJob.ts
//
// One press of Make image with Self-checking pictures on (§177,
// docs/SELF_CHECKING_PICTURES_SPEC.md Step 7), without the screen: the
// steps, the waits and which picture is shown. The AI calls, saving and
// the job record come in as functions, so this is tested with fake timers
// and no network.
//
// Checked: two pictures asked for at once with the same request. Each is
// saved as soon as it arrives, before any check, so a closed tab never
// loses it; the first is saved as the one shown, "not checked". Each is
// checked as soon as it's saved. If the second isn't back 60 s after the
// first, carry on with one. The better one (decide.ts, 4.7) is shown.
// Quick: one picture, saved, "Not checked". No repairs yet (Step 8).
//
// No picture within 2 minutes, or none at all: the job fails, and the
// database gives its picture back (render_job_finish).

import type { CheckStatus, DesignRender, MadeRender, RenderAttempt } from '../renders';
import { betterWhole, type Verdict } from './decide';

export const FIRST_PICTURE_MS = 120_000;
export const SECOND_PICTURE_MS = 60_000;

export const STEP_WORDS = {
  making: 'Making two pictures…',
  choosing: 'Choosing the better one…',
  quick: 'Making your picture…',
} as const;

export const NO_PICTURE = 'The picture couldn’t be made. It wasn’t counted in your pictures.';

export interface JobDeps {
  make: (attempt: RenderAttempt) => Promise<MadeRender>;
  save: (made: MadeRender, attempt: RenderAttempt, first: boolean) => Promise<DesignRender>;
  // Both inspectors and the decision; a verdict with checked false when
  // the check didn't finish.
  check: (made: MadeRender, attempt: RenderAttempt) => Promise<Verdict>;
  choose: (renderId: string, status: CheckStatus) => Promise<void>;
  record: (patch: Record<string, unknown>) => Promise<void>;
  finish: (status: 'done' | 'failed') => Promise<void>;
  onStep: (words: string) => void;
}

// `reasons`: why the shown picture wasn't checked, and why a picture
// wasn't made or came too late; shown to the software owner only (§177).
export type JobResult = { ok: true; render: DesignRender; verdict: Verdict | null; status: CheckStatus; reasons: string[] } | { ok: false; message: string };

export function checkStatusOf(v: Verdict | null): CheckStatus {
  if (!v?.checked) return 'not_checked';
  return v.faults.length === 0 ? 'matches' : 'has_faults';
}

const wait = (ms: number) => new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), ms));

interface Arrived {
  attempt: RenderAttempt;
  made: MadeRender;
  render: DesignRender;
  verdict: Promise<Verdict | null>;
}

export async function runCheckedJob(deps: JobDeps): Promise<JobResult> {
  deps.onStep(STEP_WORDS.making);
  const errors: string[] = [];
  let first = true;
  const arrived: Arrived[] = [];
  // Each picture: made, saved, then checked, as soon as it can be. null =
  // no picture (the reason kept for the message).
  const one = async (attempt: RenderAttempt): Promise<Arrived | null> => {
    try {
      const made = await deps.make(attempt);
      const isFirst = first;
      first = false;
      const render = await deps.save(made, attempt, isFirst);
      const a: Arrived = {
        attempt,
        made,
        render,
        verdict: deps.check(made, attempt).catch((err: unknown) => {
          console.error('picture check failed', err);
          return null;
        }),
      };
      arrived.push(a);
      return a;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('picture', attempt, 'not made', message);
      errors.push(`${attempt}: ${message}`);
      return null;
    }
  };
  const pictures = [one('start-a'), one('start-b')];
  // The first picture, within 2 minutes; or both failed.
  const firstBack = new Promise<'one' | 'none'>((resolve) => {
    let settled = 0;
    for (const p of pictures) void p.then((a) => (a ? resolve('one') : ++settled === pictures.length && resolve('none')));
  });
  if ((await Promise.race([firstBack, wait(FIRST_PICTURE_MS)])) !== 'one') {
    await deps.record({ decisions: [{ step: 'start', errors }] });
    await deps.finish('failed');
    return { ok: false, message: errors.length ? `${NO_PICTURE} ${errors[0].replace(/^[\w-]+: /, '')}` : NO_PICTURE };
  }
  // The second, at most 60 s after the first.
  if (arrived.length < 2) await Promise.race([Promise.all(pictures), wait(SECOND_PICTURE_MS)]);
  deps.onStep(STEP_WORDS.choosing);
  const candidates = [...arrived];
  const verdicts = await Promise.all(candidates.map((a) => a.verdict));
  // Equal keeps the earlier: start A before start B.
  const order = candidates.map((a, i) => ({ a, v: verdicts[i] })).sort((x, y) => (x.a.attempt < y.a.attempt ? -1 : 1));
  let best = order[0];
  for (const next of order.slice(1)) {
    if (!best.v || !next.v) {
      if (!best.v && next.v?.checked) best = next;
      continue;
    }
    if (betterWhole(best.v, next.v) === 'later') best = next;
  }
  const status = checkStatusOf(best.v);
  const late = (['start-a', 'start-b'] as const).filter((x) => !candidates.some((a) => a.attempt === x) && !errors.some((e) => e.startsWith(`${x}:`)));
  await deps.choose(best.a.render.id, status);
  await deps.record({
    // A picture that wasn't made, or came too late, says why (§177: the
    // first live press got one picture and no reason for the other).
    decisions: [{ step: 'start', chose: best.a.attempt, ...(errors.length ? { errors } : {}), late, pictures: order.map(({ a, v }) => ({ attempt: a.attempt, render: a.render.id, verdict: summary(v) })) }],
    kept: { render: best.a.render.id, attempt: best.a.attempt, status, faults: best.v?.faults.map((f) => ({ key: f.key, severity: f.severity, words: f.words, boxes: f.boxes })) ?? [] },
  });
  await deps.finish('done');
  const reasons = [
    ...(status === 'not_checked' ? [best.v?.why ? `${best.a.attempt} not checked: ${best.v.why}` : `${best.a.attempt} not checked: the check stopped with an error (see the browser console).`] : []),
    ...errors.map((e) => `Not made: ${e}`),
    ...late.map((x) => `${x} wasn’t back within ${SECOND_PICTURE_MS / 1000} s of the first.`),
  ];
  return { ok: true, render: { ...best.a.render, checkStatus: status }, verdict: best.v, status, reasons };
}

// What the job record keeps of a verdict: enough to see why, not the boxes.
function summary(v: Verdict | null) {
  if (!v) return null;
  return { checked: v.checked, ...(v.why ? { why: v.why } : {}), layoutWrong: v.layoutWrong, looksFake: v.looksFake, lightingWrong: v.lightingWrong, faults: v.faults.map((f) => `${f.severity}:${f.key}`) };
}

export async function runQuickJob(deps: Pick<JobDeps, 'make' | 'save' | 'finish' | 'onStep'>): Promise<JobResult> {
  deps.onStep(STEP_WORDS.quick);
  const made = await Promise.race([deps.make('start-a').catch((err: unknown) => (err instanceof Error ? err : new Error(String(err)))), wait(FIRST_PICTURE_MS)]);
  if (made === 'timeout' || made instanceof Error) {
    await deps.finish('failed');
    return { ok: false, message: made instanceof Error ? `${NO_PICTURE} ${made.message}` : NO_PICTURE };
  }
  const render = await deps.save(made, 'start-a', true);
  await deps.finish('done');
  return { ok: true, render, verdict: null, status: 'not_checked', reasons: [] };
}
