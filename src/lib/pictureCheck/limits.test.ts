// The limits of self-checking pictures (§171): the app's copies must match
// what the database enforces, and a token limit reads as pictures.

import { describe, expect, it } from 'vitest';
import { JOB_CAPS, JOB_MINUTES, picturesFor, tokenLimitInPictures, TYPICAL_TOKENS } from './limits';
import sql from '../../../supabase/schema.sql?raw';

describe('picture-job limits', () => {
  it('match render_job_caps in schema.sql', () => {
    const fn = sql.slice(sql.indexOf('function public.render_job_caps'), sql.indexOf('function public.render_job_typical_tokens'));
    const caps = [...fn.matchAll(/'(\{[^']+\})'::jsonb/g)].map((m) => JSON.parse(m[1]) as Record<string, number>);
    expect(caps).toEqual([
      { picture: JOB_CAPS.checked.picture, inspector: JOB_CAPS.checked.inspector, minutes: JOB_MINUTES, typicalTokens: TYPICAL_TOKENS.checked },
      { picture: JOB_CAPS.quick.picture, inspector: JOB_CAPS.quick.inspector, minutes: JOB_MINUTES, typicalTokens: TYPICAL_TOKENS.quick },
    ]);
  });

  it('counts whole pictures only', () => {
    expect(picturesFor(3_000_000, 100_000)).toBe(30);
    expect(picturesFor(199_999, 100_000)).toBe(1);
    expect(picturesFor(50_000, 100_000)).toBe(0);
    expect(picturesFor(1_000, 0)).toBe(0);
  });

  it('says what a token limit means in pictures', () => {
    expect(tokenLimitInPictures(3_000_000, TYPICAL_TOKENS)).toBe('about 30 checked pictures or 150 quick ones');
    expect(tokenLimitInPictures(100_000, { checked: 100_000, quick: 100_000 })).toBe('about 1 checked picture or 1 quick one');
    expect(tokenLimitInPictures(8_000_000, TYPICAL_TOKENS)).toBe('about 80 checked pictures or 400 quick ones');
  });
});
