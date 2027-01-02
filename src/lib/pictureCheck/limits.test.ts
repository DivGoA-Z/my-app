// The limits of self-checking pictures (§171): the app's copies must match
// what the database enforces, and a token limit reads as pictures.

import { describe, expect, it } from 'vitest';
import { JOB_CAPS, JOB_MINUTES, picturesFor, tokenLimitInPictures, TYPICAL_TOKENS, picturesLeft, picturesLeftWords } from './limits';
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

// §177: "About 12 checked pictures left this month".
describe('pictures left', () => {
  const none = { images_per_day: null, images_per_week: null, images_per_month: null, tokens_per_day: null, tokens_per_week: null, tokens_per_month: null };
  const used = { images_day: 2, images_week: 5, images_month: 20, tokens_day: 200_000, tokens_week: 500_000, tokens_month: 1_800_000 };
  it('remaining tokens over the typical, rounded down, in the tightest period', () => {
    const left = picturesLeft({ ...none, tokens_per_day: 2_000_000, tokens_per_month: 3_050_000 }, used, 100_000);
    expect(left).toEqual({ count: 12, period: 'month' });
    expect(picturesLeftWords(left!, 'checked')).toBe('About 12 checked pictures left this month.');
  });
  it('never more than the picture limit allows', () => {
    expect(picturesLeft({ ...none, images_per_day: 3, tokens_per_day: 10_000_000 }, used, 100_000)).toEqual({ count: 1, period: 'day' });
    expect(picturesLeftWords({ count: 1, period: 'day' }, 'quick')).toBe('About 1 quick picture left today.');
  });
  it('none left, and no limit at all', () => {
    expect(picturesLeft({ ...none, tokens_per_week: 550_000 }, used, 100_000)).toEqual({ count: 0, period: 'week' });
    expect(picturesLeft({ ...none, tokens_per_week: 400_000 }, used, 100_000)).toEqual({ count: 0, period: 'week' });
    expect(picturesLeft(none, used, 100_000)).toBeNull();
    expect(picturesLeftWords({ count: 0, period: 'week' }, 'checked')).toBe('No checked pictures left this week.');
  });
});
