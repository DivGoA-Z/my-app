// One press, without the screen (§177, spec Step 7): two pictures, saved
// as they arrive, the better one shown; the waits; a quick picture.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkStatusOf, FIRST_PICTURE_MS, NO_PICTURE, runCheckedJob, runQuickJob, SECOND_PICTURE_MS, STEP_WORDS, type JobDeps } from './runJob';
import type { Fault, Verdict } from './decide';
import type { DesignRender, MadeRender, RenderAttempt } from '../renders';

const fault = (key: string, severity: Fault['severity'] = 'must'): Fault => ({ key, severity, category: 'extra', words: key, itemIds: [], boxes: [], mask: 'box', grow: 0.03, rank: 1 });
const verdict = (faults: Fault[], checked = true): Verdict => ({ checked, layoutWrong: false, looksFake: false, lightingWrong: false, fakeSigns: [], lightSigns: [], faults, checkedThings: 20 });
const made = (attempt: string): MadeRender => ({ mimeType: 'image/png', data: attempt, model: 'm' });
const render = (attempt: string): DesignRender => ({ id: `r-${attempt}`, layoutId: 'l', cameraLabel: 'Camera 1', styling: 'bare', model: 'm', imageUrl: 'u', imagePath: 'p', createdAt: '', promptName: null, jobId: 'j', checkStatus: null });

// A world where each picture arrives after `ms[attempt]` (null = fails).
function world(ms: Partial<Record<RenderAttempt, number | null>>, verdicts: Partial<Record<RenderAttempt, Verdict | 'fails'>>) {
  const log: string[] = [];
  const deps: JobDeps = {
    make: (a) =>
      new Promise((resolve, reject) => {
        const t = ms[a];
        if (t === null) setTimeout(() => reject(new Error('Blocked (SAFETY).')), 10);
        else setTimeout(() => resolve(made(a)), t ?? 1000);
      }),
    save: async (_m, a, first) => (log.push(`save ${a}${first ? ' first' : ''}`), render(a)),
    check: async (_m, a) => {
      const v = verdicts[a];
      if (v === 'fails') throw new Error('no');
      return v ?? verdict([]);
    },
    choose: async (id, status) => void log.push(`choose ${id} ${status}`),
    record: async () => void log.push('record'),
    finish: async (s) => void log.push(`finish ${s}`),
    onStep: (w) => void log.push(w),
  };
  return { deps, log };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const run = async (p: Promise<unknown>, ms = 10 * 60_000) => {
  await vi.advanceTimersByTimeAsync(ms);
  return p;
};

describe('a checked picture', () => {
  it('makes two, saves each as it arrives (the first as the one shown), and shows the better', async () => {
    const { deps, log } = world({ 'start-a': 20_000, 'start-b': 25_000 }, { 'start-a': verdict([fault('x')]), 'start-b': verdict([]) });
    const r = await run(runCheckedJob(deps));
    expect(r).toMatchObject({ ok: true, status: 'matches', render: { id: 'r-start-b', checkStatus: 'matches' } });
    expect(log).toEqual([STEP_WORDS.making, 'save start-a first', 'save start-b', STEP_WORDS.choosing, 'choose r-start-b matches', 'record', 'finish done']);
  });
  it('a tie keeps start A', async () => {
    const { deps } = world({ 'start-a': 30_000, 'start-b': 20_000 }, { 'start-a': verdict([fault('x')]), 'start-b': verdict([fault('y')]) });
    expect(await run(runCheckedJob(deps))).toMatchObject({ render: { id: 'r-start-a' }, status: 'has_faults' });
  });
  it('carries on with one if the second isn’t back 60 s after the first', async () => {
    const { deps, log } = world({ 'start-a': 20_000, 'start-b': 20_000 + SECOND_PICTURE_MS + 5_000 }, { 'start-b': verdict([]) , 'start-a': verdict([fault('x', 'minor')]) });
    const r = await run(runCheckedJob(deps));
    expect(r).toMatchObject({ render: { id: 'r-start-a' }, status: 'has_faults' });
    // The late one is still saved, but not shown.
    expect(log).toContain('save start-b');
    expect(log.indexOf('choose r-start-a has_faults')).toBeLessThan(log.indexOf('save start-b'));
  });
  it('one picture failed: the other is shown, and the record says why', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps } = world({ 'start-a': null, 'start-b': 30_000 }, {});
    const patches: Record<string, unknown>[] = [];
    deps.record = async (p) => void patches.push(p);
    expect(await run(runCheckedJob(deps))).toMatchObject({ ok: true, render: { id: 'r-start-b' }, status: 'matches' });
    expect(patches[0].decisions).toMatchObject([{ errors: ['start-a: Blocked (SAFETY).'], late: [] }]);
    expect(((await run(runCheckedJob(world({ 'start-a': null, 'start-b': 30_000 }, {}).deps))) as { reasons: string[] }).reasons).toEqual(['Not made: start-a: Blocked (SAFETY).']);
  });
  it('a check that didn’t finish: "Not checked", and never beats a checked one', async () => {
    const a = world({}, { 'start-a': 'fails', 'start-b': verdict([fault('x'), fault('y')]) });
    expect(await run(runCheckedJob(a.deps))).toMatchObject({ render: { id: 'r-start-b' }, status: 'has_faults' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const b = world({}, { 'start-a': 'fails', 'start-b': 'fails' });
    expect(await run(runCheckedJob(b.deps))).toMatchObject({ render: { id: 'r-start-a' }, status: 'not_checked' });
  });
  it('no picture within 2 minutes: fails, not counted', async () => {
    const { deps, log } = world({ 'start-a': FIRST_PICTURE_MS + 1, 'start-b': FIRST_PICTURE_MS + 1 }, {});
    const p = runCheckedJob(deps);
    await vi.advanceTimersByTimeAsync(FIRST_PICTURE_MS);
    expect(await p).toEqual({ ok: false, message: NO_PICTURE });
    expect(log).toContain('finish failed');
    expect(log).not.toContain('choose');
  });
  it('both refused: fails at once, saying why', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps, log } = world({ 'start-a': null, 'start-b': null }, {});
    const p = runCheckedJob(deps);
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toEqual({ ok: false, message: `${NO_PICTURE} Blocked (SAFETY).` });
    expect(log.at(-2)).toBe('record');
    expect(log.at(-1)).toBe('finish failed');
  });
  it('the job record says why a picture wasn’t checked', async () => {
    const { deps } = world({}, { 'start-a': { ...verdict([], false), why: 'blind: Nothing to make an image from.' }, 'start-b': { ...verdict([], false), why: 'compare: The check took too long.' } });
    const patches: Record<string, unknown>[] = [];
    deps.record = async (p) => void patches.push(p);
    await run(runCheckedJob(deps));
    expect(JSON.stringify(patches[0].decisions)).toContain('blind: Nothing to make an image from.');
    const r = (await run(runCheckedJob(world({ 'start-a': 20_000, 'start-b': 20_000 + SECOND_PICTURE_MS + 5_000 }, { 'start-a': { ...verdict([], false), why: 'compare: The check took too long.' } }).deps))) as { reasons: string[] };
    expect(r.reasons).toEqual(['start-a not checked: compare: The check took too long.', 'start-b wasn’t back within 60 s of the first.']);
  });
});

describe('a quick picture', () => {
  it('makes one, saves it as "Not checked"', async () => {
    const { deps, log } = world({ 'start-a': 15_000 }, {});
    expect(await run(runQuickJob(deps))).toMatchObject({ ok: true, status: 'not_checked', verdict: null });
    expect(log).toEqual([STEP_WORDS.quick, 'save start-a first', 'finish done']);
  });
  it('none in 2 minutes: fails', async () => {
    const { deps } = world({ 'start-a': FIRST_PICTURE_MS + 1 }, {});
    const p = runQuickJob(deps);
    await vi.advanceTimersByTimeAsync(FIRST_PICTURE_MS);
    expect(await p).toEqual({ ok: false, message: NO_PICTURE });
  });
});

describe('the line under the picture', () => {
  it('matches only with nothing at all to look at', () => {
    expect(checkStatusOf(verdict([]))).toBe('matches');
    expect(checkStatusOf(verdict([fault('m', 'minor')]))).toBe('has_faults');
    expect(checkStatusOf(verdict([], false))).toBe('not_checked');
    expect(checkStatusOf(null)).toBe('not_checked');
  });
});
