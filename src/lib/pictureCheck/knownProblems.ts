// src/lib/pictureCheck/knownProblems.ts
//
// Reading and writing the software owner's Known problems (§173, spec
// Step 3; table picture_known_problems), and asking the Worker for the AI
// rewrite. The database enforces who may (super admin only), at most 15 on,
// and 200 characters a text; this file only reads and writes.

import { supabase } from '../Supabaseclient';
import { MAX_ON, wordsKey, type AiWording, type Area, type ProblemInUse, type Severity, type UseFor } from './knownProblemRules';

export interface KnownProblem {
  id: string;
  whatGoesWrong: string;
  shouldLookLike: string;
  area: Area;
  severity: Severity;
  useFor: UseFor;
  // The APPROVED wording; null until "Use this".
  ai: AiWording | null;
  approvedWords: string | null;
  createdAt: string;
}

interface Row {
  id: string;
  what_goes_wrong: string;
  should_look_like: string;
  area: Area;
  severity: Severity;
  use_for: UseFor;
  ai_picture: string | null;
  ai_check: string | null;
  ai_repair: string | null;
  approved_words: string | null;
  created_at: string;
}

const fromRow = (r: Row): KnownProblem => ({
  id: r.id,
  whatGoesWrong: r.what_goes_wrong,
  shouldLookLike: r.should_look_like,
  area: r.area,
  severity: r.severity,
  useFor: r.use_for,
  ai: r.ai_picture && r.ai_check && r.ai_repair ? { picture: r.ai_picture, check: r.ai_check, repair: r.ai_repair } : null,
  approvedWords: r.approved_words,
  createdAt: r.created_at,
});

const notSetUp = (m: string) => /could not find the table|does not exist|schema cache/i.test(m);

function saveError(message: string): Error {
  if (message.includes('At most 15')) return new Error(`At most ${MAX_ON} known problems can be on. Switch one off first.`);
  if (notSetUp(message)) return new Error('Not set up yet: re-run supabase/schema.sql.');
  return new Error(`Couldn’t save: ${message}`);
}

export async function listKnownProblems(): Promise<KnownProblem[]> {
  const { data, error } = await supabase.from('picture_known_problems').select('*').order('created_at').order('id');
  if (error) throw new Error(notSetUp(error.message) ? 'Not set up yet: re-run supabase/schema.sql.' : `Couldn’t load the known problems: ${error.message}`);
  return (data as Row[]).map(fromRow);
}

export interface ProblemWords {
  whatGoesWrong: string;
  shouldLookLike: string;
  area: Area;
  severity: Severity;
  useFor: UseFor;
}

// Saves the owner's words and settings. With `approve`, also the AI
// wording, approved as written from these words. Without it, any earlier
// approved wording stays as it is (and stays in use). `businessId` is the
// owner's own business: "Only our business (testing)" means its pictures.
export async function saveKnownProblem(id: string | null, words: ProblemWords, businessId: string | null, approve?: AiWording): Promise<KnownProblem> {
  const row: Record<string, unknown> = {
    what_goes_wrong: words.whatGoesWrong.trim(),
    should_look_like: words.shouldLookLike.trim(),
    area: words.area,
    severity: words.severity,
    use_for: words.useFor,
  };
  if (approve) {
    Object.assign(row, {
      ai_picture: approve.picture.trim(),
      ai_check: approve.check.trim(),
      ai_repair: approve.repair.trim(),
      approved_words: wordsKey(words.whatGoesWrong, words.shouldLookLike, words.area),
      approved_at: new Date().toISOString(),
    });
  }
  const query = id
    ? supabase.from('picture_known_problems').update(row).eq('id', id)
    : supabase.from('picture_known_problems').insert({ ...row, id: crypto.randomUUID(), testing_business_id: businessId });
  const { data, error } = await query.select('*').single();
  if (error) throw saveError(error.message);
  return fromRow(data as Row);
}

export async function setProblemUseFor(id: string, useFor: UseFor): Promise<KnownProblem> {
  const { data, error } = await supabase.from('picture_known_problems').update({ use_for: useFor }).eq('id', id).select('*').single();
  if (error) throw saveError(error.message);
  return fromRow(data as Row);
}

export async function deleteKnownProblem(id: string): Promise<void> {
  const { error } = await supabase.from('picture_known_problems').delete().eq('id', id);
  if (error) throw new Error(`Couldn’t delete: ${error.message}`);
}

export type RewriteResult = { ok: AiWording } | { question: string };

// The AI rewrite (worker/knownProblemHandler.ts). Throws with a message to
// show when it fails.
export async function rewriteKnownProblem(words: Pick<ProblemWords, 'whatGoesWrong' | 'shouldLookLike' | 'area'>): Promise<RewriteResult> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  const res = await fetch('/api/known-problems/rewrite', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ whatGoesWrong: words.whatGoesWrong, shouldLookLike: words.shouldLookLike, where: words.area }),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<AiWording> & { question?: string | null; error?: string };
  if (!res.ok) throw new Error(body.error ?? `The AI rewrite isn’t available right now (${res.status}).`);
  if (body.question) return { question: body.question };
  return { ok: { picture: body.picture ?? '', check: body.check ?? '', repair: body.repair ?? '' } };
}

// The approved wording a picture of this business may use (spec Step 3):
// known_problems_in_use(), never the owner's own words. If the list can't
// be loaded, carry on without it: it never stops a picture.
export async function fetchKnownProblemsInUse(): Promise<ProblemInUse[]> {
  const { data, error } = await supabase.rpc('known_problems_in_use');
  if (error || !Array.isArray(data)) return [];
  return data as ProblemInUse[];
}
