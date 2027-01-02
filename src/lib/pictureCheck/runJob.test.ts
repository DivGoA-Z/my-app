// One press, without the screen (§177, spec Step 7): two pictures, saved
// as they arrive, the better one shown; the waits; a quick picture.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkStatusOf, FIRST_PICTURE_MS, JOB_STOP_MS, NO_PICTURE, runCheckedJob, runQuickJob, SECOND_PICTURE_MS, STEP_WORDS, type JobDeps } from './runJob';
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

// ---- §178: the turns ---------------------------------------------------

describe('up to two turns of repairs', () => {
  const at = (y: number, x: number): Fault['boxes'][number] => [y, x, y + 50, x + 50];
  const f = (key: string, over: Partial<Fault> = {}): Fault => ({ ...fault(key), boxes: [at(100, 100)], ...over });
  // A world with repairs: each call's verdict by attempt, and a log.
  function repairWorld(verdicts: Partial<Record<RenderAttempt, Verdict>>, over: Partial<import('./runJob').RepairDeps> = {}) {
    const base = world({}, verdicts);
    const calls: string[] = [];
    base.deps.repair = {
      patch: async (_m, faults) => (calls.push(`patch ${faults.map((x) => x.key).join(',')}`), { made: made('patched'), areas: Object.fromEntries(faults.map((x) => [x.key, new Uint8Array([1])])), seamed: [] }),
      restore: async (_p, _b, areas) => (calls.push(`restore ${areas.length}`), made('restored')),
      relight: async (_m, _v, spoiled) => (calls.push(`relight${spoiled.length ? ` spoiled:${spoiled.map((x) => x.key)}` : ''}`), made('relit')),
      redo: async (faults) => (calls.push(`redo ${faults.map((x) => x.key).join(',')}`), made('redone')),
      ...over,
    };
    base.deps.save = async (_m, a, first) => (base.log.push(`save ${a}${first ? ' first' : ''}`), render(a));
    return { ...base, calls };
  }
  const lighting = (faults: Fault[] = []): Verdict => ({ ...verdict(faults), lightingWrong: true, lightSigns: ['extra_light'] });

  it('matches at the start: no turn is used', async () => {
    const w = repairWorld({ 'start-a': verdict([]), 'start-b': verdict([f('x')]) });
    expect(await run(runCheckedJob(w.deps))).toMatchObject({ status: 'matches', render: { id: 'r-start-a' } });
    expect(w.calls).toEqual([]);
  });

  it('turn 1 patches 1–3 faults; a fixed one is kept, and turn 2 patches what’s left', async () => {
    const w = repairWorld({
      'start-a': verdict([f('a'), f('b', { boxes: [at(600, 600)] })]),
      'start-b': verdict([f('a'), f('b'), f('c')]),
      'turn-1': verdict([f('b', { boxes: [at(600, 600)] })]), // a fixed, b not
      'turn-2': verdict([]),
    });
    const r = await run(runCheckedJob(w.deps));
    // b's area didn't fix b: restored after turn 1, then grown twice as far in turn 2.
    expect(w.calls).toEqual(['patch a,b', 'restore 1', 'patch b']);
    expect(r).toMatchObject({ status: 'matches', render: { id: 'r-turn-2' } });
    expect(w.log).toContain(STEP_WORDS.fixing(2));
    expect(w.log).toContain(STEP_WORDS.checking);
  });

  it('a patch that fixes nothing is rejected: the picture before it stays', async () => {
    const w = repairWorld({ 'start-a': verdict([f('a')]), 'start-b': verdict([f('a'), f('b')]), 'turn-1': verdict([f('a')]), 'turn-2': verdict([f('a')]) });
    expect(await run(runCheckedJob(w.deps))).toMatchObject({ render: { id: 'r-start-a' }, status: 'has_faults' });
    expect(w.calls).toEqual(['patch a', 'patch a']);
  });

  it('a relight that moves the window is rejected, and the patched picture is shown; turn 2 names what it spoiled', async () => {
    const window = f('opening:opening:win', { category: 'opening', rank: 3 });
    const w = repairWorld({
      'start-a': lighting([f('a')]),
      'start-b': lighting([f('a'), f('b')]),
      'turn-1': lighting([]), // the patch worked, the light is still wrong
      'turn-2-light': verdict([window]), // the relight moved the window
    });
    const r = await run(runCheckedJob(w.deps));
    expect(w.calls).toEqual(['patch a', 'relight']);
    expect(r).toMatchObject({ render: { id: 'r-turn-1' } });
    expect(w.log).toContain(STEP_WORDS.light);
  });

  it('a rejected turn-1 relight: turn 2 relights again, naming what it spoiled', async () => {
    const window = f('opening:opening:win', { category: 'opening', rank: 3 });
    const w = repairWorld({ 'start-a': lighting(), 'start-b': lighting([f('b')]), 'turn-1': verdict([window]), 'turn-2-light': verdict([]) });
    expect(await run(runCheckedJob(w.deps))).toMatchObject({ status: 'matches', render: { id: 'r-turn-2-light' } });
    expect(w.calls).toEqual(['relight', 'relight spoiled:opening:opening:win']);
  });

  it('layout wrong: redo; a worse redo is rejected', async () => {
    const wrong = { ...verdict([f('a')]), layoutWrong: true };
    const w = repairWorld({ 'start-a': wrong, 'start-b': wrong, 'turn-1': { ...verdict([f('a'), f('b')]), layoutWrong: true }, 'turn-2': verdict([f('c')]) });
    const r = await run(runCheckedJob(w.deps));
    expect(w.calls).toEqual(['redo a', 'redo a']);
    expect(r).toMatchObject({ render: { id: 'r-turn-2' } });
    expect(w.log).toContain(STEP_WORDS.redo);
  });

  it('a third turn never starts', async () => {
    const w = repairWorld({ 'start-a': lighting([f('a')]), 'start-b': lighting([f('a'), f('b')]), 'turn-1': lighting([f('a')]), 'turn-2': lighting([f('a')]), 'turn-2-light': lighting([f('a')]) });
    await run(runCheckedJob(w.deps));
    expect(w.calls).toEqual(['patch a', 'patch a', 'relight']);
  });

  it('nothing new starts after 5 minutes from the press', async () => {
    let t = 0;
    const w = repairWorld({ 'start-a': verdict([f('a')]), 'start-b': verdict([f('a'), f('b')]) });
    w.deps.now = () => t;
    const p = runCheckedJob(w.deps);
    t = JOB_STOP_MS; // the starts took 5 minutes
    const r = await run(p);
    expect(w.calls).toEqual([]);
    expect((r as { reasons: string[] }).reasons).toContain('Stopped before turn-1: 5 minutes had passed.');
  });

  it('a repair that fails changes nothing, and says why', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const w = repairWorld({ 'start-a': verdict([f('a')]), 'start-b': verdict([f('a'), f('b')]) }, { patch: async () => Promise.reject(new Error('The image service returned an error (500).')) });
    const r = await run(runCheckedJob(w.deps));
    expect(r).toMatchObject({ render: { id: 'r-start-a' }, status: 'has_faults' });
    expect((r as { reasons: string[] }).reasons).toContain('turn-1 patch failed: The image service returned an error (500).');
  });
});
