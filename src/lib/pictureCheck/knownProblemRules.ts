// src/lib/pictureCheck/knownProblemRules.ts
//
// The pure rules of Known problems (§173, docs/SELF_CHECKING_PICTURES_SPEC.md
// Step 3), shared by the page, the Worker's rewrite and (Step 4) the prompt:
// the "Where?" choices, what an approved wording was written from, a
// problem's status, the warnings on a rewrite, and which problems reach one
// prompt. No Supabase here, so the Worker can import it.

export const AREAS = {
  appliances: 'Appliances',
  lighting: 'Lighting',
  windows_doors: 'Windows and doors',
  cabinets: 'Cabinets',
  surfaces: 'Surfaces',
  whole: 'Whole picture',
} as const;
export type Area = keyof typeof AREAS;

export const SEVERITIES = { must: 'Must fix', minor: 'Minor' } as const;
export type Severity = keyof typeof SEVERITIES;

export const USE_FOR = { testing: 'Only our business (testing)', everyone: 'Everyone', off: 'Off' } as const;
export type UseFor = keyof typeof USE_FOR;

export const MAX_TEXT = 200;
export const MAX_ON = 15;
export const MAX_IN_PROMPT = 6;

export interface AiWording {
  picture: string;
  check: string;
  repair: string;
}

// What an approved wording was written from. Must match the database's
// known_problem_words(), which seeded the starting rows.
export const wordsKey = (what: string, should: string, area: Area): string => `${what.trim()}\n${should.trim()}\n${area}`;

export type ProblemStatus = 'draft' | 'in_use' | 'changed';

// draft: no approved wording, so no picture uses it. changed: the owner's
// words or "Where?" changed since the wording was approved; the earlier
// wording stays in use until a new one is approved.
export function problemStatus(p: { whatGoesWrong: string; shouldLookLike: string; area: Area; ai: AiWording | null; approvedWords: string | null }): ProblemStatus {
  if (!p.ai) return 'draft';
  return p.approvedWords === wordsKey(p.whatGoesWrong, p.shouldLookLike, p.area) ? 'in_use' : 'changed';
}

const NEGATIVE = /\b(no|not|avoid|without)\b/i;
const NUMBER = /\d+(?:[.,]\d+)?/g;

// Spec Step 3: warn, never block, when the "picture" text names what not
// to draw (naming a fault can cause it), or a text has a number the owner
// didn't write.
export function rewriteWarnings(ai: AiWording, ownerWords: string): string[] {
  const out: string[] = [];
  const neg = ai.picture.match(NEGATIVE);
  if (neg) out.push(`“For making the picture” says “${neg[0]}”. It should describe only the right result.`);
  const owners = new Set(ownerWords.match(NUMBER) ?? []);
  const added = new Set<string>();
  for (const t of [ai.picture, ai.check, ai.repair]) for (const n of t.match(NUMBER) ?? []) if (!owners.has(n)) added.add(n);
  if (added.size) out.push(`The AI added ${added.size === 1 ? 'a number' : 'numbers'} you didn’t write: ${[...added].join(', ')}.`);
  for (const [label, t] of [['For making the picture', ai.picture], ['For checking the picture', ai.check], ['For repairing the picture', ai.repair]] as const) {
    if (t.length > MAX_TEXT) out.push(`“${label}” is ${t.length} characters; shorten it to ${MAX_TEXT}.`);
  }
  return out;
}

export interface ProblemInUse {
  id: string;
  where: Area;
  severity: Severity;
  picture: string;
  check: string;
  repair: string;
}

// Which problems go into one prompt: only those whose "Where?" is in view
// (Lighting and Whole picture always are), at most 6, Must fix first, then
// the most often seen, then the list's own order.
export function problemsForPrompt(list: ProblemInUse[], inView: ReadonlySet<Area>, seen: Readonly<Record<string, number>> = {}): ProblemInUse[] {
  const shown = (a: Area) => a === 'lighting' || a === 'whole' || inView.has(a);
  return list
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => shown(p.where))
    .sort((a, b) => (a.p.severity === b.p.severity ? 0 : a.p.severity === 'must' ? -1 : 1) || (seen[b.p.id] ?? 0) - (seen[a.p.id] ?? 0) || a.i - b.i)
    .slice(0, MAX_IN_PROMPT)
    .map(({ p }) => p);
}
