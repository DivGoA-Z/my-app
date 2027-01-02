// src/lib/pictureCheck/limits.ts
//
// Every limit of self-checking pictures (§171,
// docs/SELF_CHECKING_PICTURES_SPEC.md) in one file, because they are
// starting guesses to be tuned after the trial (Step 10).
//
// The per-job caps and the typical tokens are ENFORCED by the database
// (render_job_caps in supabase/schema.sql); the copies here are for the
// app's own sums, such as what a token limit means in pictures. Change
// both together. limits.test.ts fails if they drift.

// Per job (one press of Make image). A checked job: two starting
// pictures, up to three repairs; ten inspector calls planned, two spare
// for retries. All within JOB_MINUTES of the press.
export const JOB_CAPS = {
  checked: { picture: 5, inspector: 12 },
  quick: { picture: 1, inspector: 0 },
} as const;
export const JOB_MINUTES = 6;

// What one job typically uses until a business has 5 finished jobs of
// that choice (then the average of its last 20). From Step 0
// (docs/PICTURE_CHECK_SPIKE.md): a checked picture used 71,000-142,000
// tokens, a quick one 17,000-22,000.
export const TYPICAL_TOKENS = { checked: 100_000, quick: 20_000 } as const;

export type PictureChoice = keyof typeof TYPICAL_TOKENS;

// What counts as in view (spec 4.4), from the item map: clearly visible
// = at least this share of the picture's pixels and not touching its
// edge; partly visible = any other item with at least PARTLY_VISIBLE_MIN_PX
// pixels; fewer = out of view.
export const CLEARLY_VISIBLE_SHARE = 0.003;
export const PARTLY_VISIBLE_MIN_PX = 50;

// Rupees per US dollar, for the cost figures in reports (spec section 6).
export const INR_PER_USD = 90;

// How many pictures of a choice a number of tokens pays for, rounded down.
export function picturesFor(tokens: number, typical: number): number {
  if (!(typical > 0) || !(tokens > 0)) return 0;
  return Math.floor(tokens / typical);
}

// "about 30 checked pictures or 150 quick ones", what a token limit means.
export function tokenLimitInPictures(limit: number, typical: { checked: number; quick: number }): string {
  const checked = picturesFor(limit, typical.checked);
  const quick = picturesFor(limit, typical.quick);
  return `about ${checked.toLocaleString('en-IN')} checked ${checked === 1 ? 'picture' : 'pictures'} or ${quick.toLocaleString('en-IN')} quick ${quick === 1 ? 'one' : 'ones'}`;
}

// §177 (spec Step 7): "About 12 checked pictures left this month": the
// remaining tokens over the typical tokens for the choice, rounded down,
// never more than the picture limit allows, in whichever period is
// tightest. null = no limit at all.
export type LimitPeriod = 'day' | 'week' | 'month';
export const PERIOD_WORDS: Record<LimitPeriod, string> = { day: 'today', week: 'this week', month: 'this month' };

export function picturesLeft(
  limits: Record<`${'images' | 'tokens'}_per_${LimitPeriod}`, number | null>,
  used: Record<`${'images' | 'tokens'}_${LimitPeriod}`, number>,
  typical: number
): { count: number; period: LimitPeriod } | null {
  let best: { count: number; period: LimitPeriod } | null = null;
  for (const period of ['day', 'week', 'month'] as const) {
    const images = limits[`images_per_${period}`];
    const tokens = limits[`tokens_per_${period}`];
    const counts = [
      images === null ? Infinity : Math.max(0, images - used[`images_${period}`]),
      tokens === null ? Infinity : picturesFor(tokens - used[`tokens_${period}`], typical),
    ];
    const count = Math.min(...counts);
    if (count !== Infinity && (!best || count < best.count)) best = { count, period };
  }
  return best;
}

export function picturesLeftWords(left: { count: number; period: LimitPeriod }, choice: PictureChoice): string {
  if (left.count === 0) return `No ${choice} pictures left ${PERIOD_WORDS[left.period]}.`;
  return `About ${left.count.toLocaleString('en-IN')} ${choice} ${left.count === 1 ? 'picture' : 'pictures'} left ${PERIOD_WORDS[left.period]}.`;
}
