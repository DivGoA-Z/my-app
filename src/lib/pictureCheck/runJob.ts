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
// first, carry on with one. The better one (decide.ts, 4.7) is kept.
// §178 (Step 8): then up to two turns of repairs (decide.ts 4.6): a patch,
// a relight or a redo, each saved as it arrives, checked by the same two
// inspectors, and kept or undone by 4.7. Nothing new starts after 5
// minutes from the press; the best picture that finished its check is
// shown. Quick: one picture, saved, "Not checked".
//
// No picture within 2 minutes, or none at all: the job fails, and the
// database gives its picture back (render_job_finish).

import type { CheckStatus, DesignRender, MadeRender, RenderAttempt } from '../renders';
import { betterWhole, judgePatch, judgeRelight, turn1, turn2Items, turn2Light, type Fault, type Verdict } from './decide';

export const FIRST_PICTURE_MS = 120_000;
export const SECOND_PICTURE_MS = 60_000;
// Start nothing new after this, from the press (spec Step 8).
export const JOB_STOP_MS = 5 * 60_000;

export const STEP_WORDS = {
  making: 'Making two pictures…',
  choosing: 'Choosing the better one…',
  quick: 'Making your picture…',
  fixing: (n: number) => `Fixing ${n} ${n === 1 ? 'thing' : 'things'}…`,
  light: 'Improving the light…',
  redo: 'Trying again…',
  checking: 'Checking the result…',
};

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
  // §178: the repairs. Without them the job stops at the better start.
  repair?: RepairDeps;
  now?: () => number;
}

export interface RepairDeps {
  // A patch of these faults, pasted back and with seamed areas already
  // restored; `areas` is each fault's area, by its key (faults with no
  // area aren't in it).
  patch: (before: MadeRender, faults: Fault[]) => Promise<{ made: MadeRender; areas: Record<string, Uint8Array>; seamed: string[] }>;
  // These areas put back exactly as they were before the patch.
  restore: (patched: MadeRender, before: MadeRender, areas: Uint8Array[]) => Promise<MadeRender>;
  relight: (before: MadeRender, verdict: Verdict, spoiled: Fault[]) => Promise<MadeRender>;
  redo: (faults: Fault[]) => Promise<MadeRender>;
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
  const startedAt = (deps.now ?? Date.now)();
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
  const late = (['start-a', 'start-b'] as const).filter((x) => !candidates.some((a) => a.attempt === x) && !errors.some((e) => e.startsWith(`${x}:`)));
  // A picture that wasn't made, or came too late, says why (§177: the
  // first live press got one picture and no reason for the other).
  const decisions: Record<string, unknown>[] = [
    { step: 'start', chose: best.a.attempt, ...(errors.length ? { errors } : {}), late, pictures: order.map(({ a, v }) => ({ attempt: a.attempt, render: a.render.id, verdict: summary(v) })) },
  ];
  const reasons: string[] = [...errors.map((e) => `Not made: ${e}`), ...late.map((x) => `${x} wasn’t back within ${SECOND_PICTURE_MS / 1000} s of the first.`)];

  // ---- §178: up to two turns of repairs, on the best picture so far.
  let current: Current = { render: best.a.render, made: best.a.made, verdict: best.v, attempt: best.a.attempt };
  if (deps.repair && current.verdict?.checked) {
    current = await improve(deps, deps.repair, current, startedAt, decisions, reasons);
  }

  const status = checkStatusOf(current.verdict);
  if (status === 'not_checked') reasons.unshift(current.verdict?.why ? `${current.attempt} not checked: ${current.verdict.why}` : `${current.attempt} not checked: the check stopped with an error (see the browser console).`);
  await deps.choose(current.render.id, status);
  await deps.record({
    decisions,
    kept: { render: current.render.id, attempt: current.attempt, status, faults: current.verdict?.faults.map((f) => ({ key: f.key, severity: f.severity, words: f.words, boxes: f.boxes })) ?? [] },
  });
  await deps.finish('done');
  return { ok: true, render: { ...current.render, checkStatus: status }, verdict: current.verdict, status, reasons };
}

interface Current {
  render: DesignRender;
  made: MadeRender;
  verdict: Verdict | null;
  attempt: RenderAttempt;
}

// The two turns (spec 4.6). Each repair: made, saved as it arrives,
// checked, then kept or undone (4.7). A repair that fails or isn't checked
// changes nothing: the best picture stays.
async function improve(deps: JobDeps, repair: RepairDeps, start: Current, startedAt: number, decisions: Record<string, unknown>[], reasons: string[]): Promise<Current> {
  const now = deps.now ?? Date.now;
  const inTime = () => now() - startedAt < JOB_STOP_MS;
  let best = start;
  const patchedBefore: string[] = [];
  let spoiledLast: Fault[] = [];

  const checked = async (made: MadeRender, attempt: RenderAttempt): Promise<{ render: DesignRender; verdict: Verdict | null }> => {
    const render = await deps.save(made, attempt, false);
    deps.onStep(STEP_WORDS.checking);
    const verdict = await deps.check(made, attempt).catch((err: unknown) => {
      console.error('picture check failed', err);
      return null;
    });
    return { render, verdict };
  };
  const failed = (attempt: RenderAttempt, action: string, err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(attempt, action, 'failed', message);
    decisions.push({ step: attempt, action, error: message });
    reasons.push(`${attempt} ${action} failed: ${message}`);
  };

  const doPatch = async (attempt: RenderAttempt, faults: Fault[]) => {
    deps.onStep(STEP_WORDS.fixing(faults.length));
    let r;
    try {
      r = await repair.patch(best.made, faults);
    } catch (err) {
      return failed(attempt, 'patch', err);
    }
    const patched = faults.filter((f) => r.areas[f.key]);
    patchedBefore.push(...patched.map((f) => f.key));
    const { render, verdict } = await checked(r.made, attempt);
    if (!verdict?.checked || !best.verdict) {
      decisions.push({ step: attempt, action: 'patch', faults: faults.map((f) => f.key), kept: false, why: verdict?.why ?? 'not checked' });
      return;
    }
    const j = judgePatch(best.verdict, patched, verdict);
    decisions.push({ step: attempt, action: 'patch', faults: faults.map((f) => f.key), seamed: r.seamed, groups: j.groups.map((g) => ({ faults: g.faultKeys, keep: g.keep })), kept: !j.rejected, verdict: summary(j.verdict) });
    if (j.rejected) return;
    const undo = j.groups.filter((g) => !g.keep).flatMap((g) => g.faultKeys.map((k) => r.areas[k]).filter(Boolean));
    let made = r.made;
    let keptRender = render;
    if (undo.length) {
      made = await repair.restore(r.made, best.made, undo);
      keptRender = await deps.save(made, attempt, false);
    }
    best = { render: keptRender, made, verdict: j.verdict, attempt };
  };

  const doRelight = async (attempt: RenderAttempt) => {
    deps.onStep(STEP_WORDS.light);
    let made;
    try {
      made = await repair.relight(best.made, best.verdict!, spoiledLast);
    } catch (err) {
      return failed(attempt, 'relight', err);
    }
    const { render, verdict } = await checked(made, attempt);
    const j = verdict?.checked ? judgeRelight(best.verdict!, verdict) : { keep: false, spoiled: [] };
    decisions.push({ step: attempt, action: 'relight', kept: j.keep, spoiled: j.spoiled.map((f) => f.key), verdict: summary(verdict) });
    if (j.keep) best = { render, made, verdict, attempt };
    else spoiledLast = j.spoiled;
  };

  const doRedo = async (attempt: RenderAttempt, faults: Fault[]) => {
    deps.onStep(STEP_WORDS.redo);
    let made;
    try {
      made = await repair.redo(faults);
    } catch (err) {
      return failed(attempt, 'redo', err);
    }
    const { render, verdict } = await checked(made, attempt);
    const keep = !!verdict?.checked && betterWhole(best.verdict!, verdict) === 'later';
    decisions.push({ step: attempt, action: 'redo', kept: keep, verdict: summary(verdict) });
    if (keep) best = { render, made, verdict, attempt };
  };

  const stopped = (at: string) => {
    decisions.push({ step: at, stopped: 'after 5 minutes' });
    reasons.push(`Stopped before ${at}: 5 minutes had passed.`);
  };

  // Turn 1, on the better starting picture.
  const first = turn1(best.verdict!);
  decisions.push({ step: 'turn-1', next: first.action });
  if (first.action === 'done') return best;
  if (!inTime()) {
    stopped('turn-1');
    return best;
  }
  if (first.action === 'patch') await doPatch('turn-1', first.faults);
  else if (first.action === 'redo') await doRedo('turn-1', first.faults);
  else await doRelight('turn-1');

  // Turn 2, on the best so far, whether or not turn 1 worked: first the
  // items, then the light. Then stop: there is no third turn.
  const items = turn2Items(best.verdict!, patchedBefore);
  if (items) {
    if (!inTime()) {
      stopped('turn-2');
      return best;
    }
    if (items.action === 'patch') await doPatch('turn-2', items.faults);
    else await doRedo('turn-2', items.faults);
  }
  if (turn2Light(best.verdict!)) {
    if (!inTime()) {
      stopped('turn-2-light');
      return best;
    }
    await doRelight('turn-2-light');
  }
  return best;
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
