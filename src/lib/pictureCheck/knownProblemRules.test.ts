// Known problems' rules (§173): status, warnings, which reach a prompt.
import { describe, expect, it } from 'vitest';
import { problemsForPrompt, problemStatus, rewriteWarnings, wordsKey, type ProblemInUse } from './knownProblemRules';
import sql from '../../../supabase/schema.sql?raw';

const ai = { picture: 'The tap has a curved spout over the sink.', check: 'Is the spout absent?', repair: 'Add a curved spout to the tap.' };

describe('a problem’s status', () => {
  const p = { whatGoesWrong: 'Tap is missing its spout', shouldLookLike: 'A curved spout', area: 'appliances' as const };
  it('draft until approved; in use once approved; changed when the words or Where? change', () => {
    expect(problemStatus({ ...p, ai: null, approvedWords: null })).toBe('draft');
    const approvedWords = wordsKey(p.whatGoesWrong, p.shouldLookLike, p.area);
    expect(problemStatus({ ...p, ai, approvedWords })).toBe('in_use');
    expect(problemStatus({ ...p, whatGoesWrong: 'Tap has no spout', ai, approvedWords })).toBe('changed');
    expect(problemStatus({ ...p, area: 'whole', ai, approvedWords })).toBe('changed');
    // Spaces at the ends don't count as a change.
    expect(problemStatus({ ...p, whatGoesWrong: ' Tap is missing its spout ', ai, approvedWords })).toBe('in_use');
  });

  it('matches the database’s known_problem_words, which seeded the starting rows', () => {
    expect(sql).toContain("select trim(p_what) || E'\\n' || trim(p_should) || E'\\n' || p_area");
  });
});

describe('warnings on a rewrite (warn, never block)', () => {
  it('none for a clean rewrite', () => {
    expect(rewriteWarnings(ai, 'Tap is missing its spout')).toEqual([]);
  });
  it('the picture text naming what not to draw', () => {
    expect(rewriteWarnings({ ...ai, picture: 'A tap with no missing spout.' }, '')).toEqual([expect.stringContaining('says “no”')]);
    expect(rewriteWarnings({ ...ai, picture: 'Nothing odd; knotted rope.' }, '')).toEqual([]); // "not" inside a word
  });
  it('a number the owner didn’t write', () => {
    expect(rewriteWarnings({ ...ai, repair: 'Make the spout 150 mm long.' }, 'spout')).toEqual(['The AI added a number you didn’t write: 150.']);
    expect(rewriteWarnings({ ...ai, repair: 'Make it 600 mm wide.' }, 'hob is 600 wide')).toEqual([]);
  });
  it('a text over 200 characters', () => {
    expect(rewriteWarnings({ ...ai, check: 'x'.repeat(201) }, '')).toEqual([expect.stringContaining('201 characters')]);
  });
});

describe('which problems reach one prompt', () => {
  const p = (id: string, where: ProblemInUse['where'], severity: ProblemInUse['severity'] = 'must'): ProblemInUse => ({ id, where, severity, picture: id, check: id, repair: id });
  it('only what’s in view; Lighting and Whole picture always', () => {
    const list = [p('tap', 'appliances'), p('window', 'windows_doors'), p('light', 'lighting'), p('all', 'whole')];
    expect(problemsForPrompt(list, new Set()).map((x) => x.id)).toEqual(['light', 'all']);
    expect(problemsForPrompt(list, new Set(['appliances'])).map((x) => x.id)).toEqual(['tap', 'light', 'all']);
  });
  it('at most 6: Must fix first, then the most often seen', () => {
    const list = [p('m1', 'whole', 'minor'), ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => p(id, 'whole'))];
    const chosen = problemsForPrompt(list, new Set(), { g: 9, f: 3 });
    expect(chosen.map((x) => x.id)).toEqual(['g', 'f', 'a', 'b', 'c', 'd']);
    expect(chosen.some((x) => x.severity === 'minor')).toBe(false);
  });
});
