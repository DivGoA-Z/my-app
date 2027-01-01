// src/components/admin/KnownProblemsPage.tsx
//
// The software owner's Known problems page (§173, docs/SELF_CHECKING_PICTURES_SPEC.md
// Step 3): what usually goes wrong in AI pictures, written once in the
// owner's own words (English, Hindi or a mix). "Next" has AI rewrite it
// into three short texts for the picture AIs (making, checking, repairing
// a picture), shown beside the owner's words to edit. Nothing is used in
// any picture until "Use this". Only the approved AI wording is ever sent.
//
// The rewrite runs once, when a problem is saved with new words or a new
// "Where?", or on "Rewrite again"; never when a picture is made. Changing
// only how serious it is, or who it's for, saves without a rewrite.

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, ShieldAlert } from 'lucide-react';
import { PageHeader } from '../shell/AppShell';
import { SectionCard } from '../common/SectionCard';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { confirmDialog } from '../../store/confirmDialogStore';
import { useAuthStore } from '../../store/authStore';
import {
  deleteKnownProblem,
  listKnownProblems,
  rewriteKnownProblem,
  saveKnownProblem,
  setProblemUseFor,
  type KnownProblem,
  type ProblemWords,
} from '../../lib/pictureCheck/knownProblems';
import {
  AREAS,
  MAX_ON,
  MAX_TEXT,
  problemStatus,
  rewriteWarnings,
  SEVERITIES,
  USE_FOR,
  wordsKey,
  type AiWording,
  type Area,
  type Severity,
  type UseFor,
} from '../../lib/pictureCheck/knownProblemRules';

const textareaClass =
  'min-h-20 w-full rounded-[10px] border border-input bg-card px-3 py-2.5 text-[14px] leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';
const selectClass = 'h-10 rounded-[10px] border border-input bg-card px-3 text-[14px]';

const EVERYONE_CONFIRM = { title: 'This changes pictures for every business. Continue?', confirmLabel: 'Continue', destructive: false } as const;

const AI_LABELS: [keyof AiWording, string][] = [
  ['picture', 'For making the picture'],
  ['check', 'For checking the picture'],
  ['repair', 'For repairing the picture'],
];

const blankWords: ProblemWords = { whatGoesWrong: '', shouldLookLike: '', area: 'appliances', severity: 'must', useFor: 'testing' };
const wordsOf = (p: KnownProblem): ProblemWords => ({ whatGoesWrong: p.whatGoesWrong, shouldLookLike: p.shouldLookLike, area: p.area, severity: p.severity, useFor: p.useFor });

// Switching a problem to Everyone asks first; anything else doesn't.
const confirmEveryone = (from: UseFor | null, to: UseFor) => (to === 'everyone' && from !== 'everyone' ? confirmDialog(EVERYONE_CONFIRM) : Promise.resolve(true));

function Counter({ text }: { text: string }) {
  return <span className={text.length > MAX_TEXT ? 'text-destructive' : 'text-muted-foreground'}>{`${text.length} / ${MAX_TEXT}`}</span>;
}

// Adding or editing one problem: the five fields, then the AI's wording to
// approve.
function ProblemEditor({ problem, onSaved, onCancel }: { problem: KnownProblem | null; onSaved: (p: KnownProblem) => void; onCancel: () => void }) {
  const businessId = useAuthStore((s) => s.businessId);
  const [saved, setSaved] = useState<KnownProblem | null>(problem);
  const [words, setWords] = useState<ProblemWords>(problem ? wordsOf(problem) : blankWords);
  const [ai, setAi] = useState<AiWording | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const filled = words.whatGoesWrong.trim() !== '' && words.shouldLookLike.trim() !== '';
  const tooLong = words.whatGoesWrong.length > MAX_TEXT || words.shouldLookLike.length > MAX_TEXT;
  // New words or a new "Where?" need a rewrite; severity and "Use it for" don't.
  const needsRewrite = !saved?.ai || saved.approvedWords !== wordsKey(words.whatGoesWrong, words.shouldLookLike, words.area);

  async function rewrite() {
    setBusy(true);
    setQuestion(null);
    setNotice(null);
    try {
      const r = await rewriteKnownProblem(words);
      if ('question' in r) setQuestion(r.question);
      else setAi(r.ok);
    } catch (err) {
      // Keep the owner's words as a draft; never use them raw.
      try {
        const p = await saveKnownProblem(saved?.id ?? null, words, businessId);
        setSaved(p);
        setNotice(
          `${err instanceof Error ? err.message : 'The rewrite failed.'} Saved, but not in use yet. Try the rewrite again.${p.ai ? ' The earlier AI wording is still in use.' : ''}`
        );
      } catch (saveErr) {
        setNotice(saveErr instanceof Error ? saveErr.message : 'Couldn’t save.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    if (!filled || tooLong) return;
    if (needsRewrite) return rewrite();
    if (!(await confirmEveryone(saved?.useFor ?? null, words.useFor))) return;
    setBusy(true);
    try {
      onSaved(await saveKnownProblem(saved!.id, words, businessId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Couldn’t save.');
    } finally {
      setBusy(false);
    }
  }

  async function useThis() {
    if (!ai) return;
    if (!(await confirmEveryone(saved?.useFor ?? null, words.useFor))) return;
    setBusy(true);
    try {
      const p = await saveKnownProblem(saved?.id ?? null, words, businessId, ai);
      toast.success('In use from the next picture.');
      onSaved(p);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Couldn’t save.');
    } finally {
      setBusy(false);
    }
  }

  const ownerWords = `${words.whatGoesWrong}\n${words.shouldLookLike}`;
  const warnings = ai ? rewriteWarnings(ai, ownerWords) : [];
  const aiReady = ai && AI_LABELS.every(([k]) => ai[k].trim() !== '' && ai[k].length <= MAX_TEXT);

  return (
    <section aria-label={problem ? 'Edit a problem' : 'Add a problem'} className="flex flex-col gap-4 rounded-xl border border-border bg-secondary/40 p-4">
      {!ai ? (
        <>
          <Label className="flex flex-col items-stretch gap-1.5 text-[13px] font-semibold">
            What goes wrong?
            <textarea
              value={words.whatGoesWrong}
              placeholder="Chimney is much wider than the hob"
              onChange={(e) => setWords({ ...words, whatGoesWrong: e.target.value })}
              className={textareaClass}
            />
            <Counter text={words.whatGoesWrong} />
          </Label>
          <Label className="flex flex-col items-stretch gap-1.5 text-[13px] font-semibold">
            What should it look like?
            <textarea
              value={words.shouldLookLike}
              placeholder="The chimney is the same width as the hob and sits directly above it"
              onChange={(e) => setWords({ ...words, shouldLookLike: e.target.value })}
              className={textareaClass}
            />
            <Counter text={words.shouldLookLike} />
          </Label>
          <div className="flex flex-wrap gap-4">
            <Label className="flex flex-col items-stretch gap-1.5 text-[13px] font-semibold">
              Where?
              <select value={words.area} onChange={(e) => setWords({ ...words, area: e.target.value as Area })} className={selectClass}>
                {Object.entries(AREAS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Label>
            <Label className="flex flex-col items-stretch gap-1.5 text-[13px] font-semibold">
              How serious?
              <select value={words.severity} onChange={(e) => setWords({ ...words, severity: e.target.value as Severity })} className={selectClass}>
                {Object.entries(SEVERITIES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Label>
            <Label className="flex flex-col items-stretch gap-1.5 text-[13px] font-semibold">
              Use it for
              <select value={words.useFor} onChange={(e) => setWords({ ...words, useFor: e.target.value as UseFor })} className={selectClass}>
                {Object.entries(USE_FOR).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Label>
          </div>
          <p className="text-[12px] text-muted-foreground">Write in any words, in English, Hindi or a mix.</p>
          {question && (
            <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-[14px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Can you be more specific? {question}
            </p>
          )}
          {notice && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[14px] text-destructive">
              {notice}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!filled || tooLong || busy} onClick={next}>
              {busy ? (needsRewrite ? 'Rewriting…' : 'Saving…') : needsRewrite ? 'Next' : 'Save'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2 text-[14px]">
              <span className="text-[13px] font-semibold">Your words</span>
              <p>{words.whatGoesWrong}</p>
              <p className="text-muted-foreground">Should look like: {words.shouldLookLike}</p>
              <p className="text-[12px] text-muted-foreground">
                {AREAS[words.area]} · {SEVERITIES[words.severity]} · {USE_FOR[words.useFor]}
              </p>
            </div>
            <div className="flex flex-col gap-3">
              <span className="text-[13px] font-semibold">What the AI will read</span>
              {AI_LABELS.map(([k, label]) => (
                <Label key={k} className="flex flex-col items-stretch gap-1.5 text-[13px] font-semibold">
                  {label}
                  <textarea value={ai[k]} onChange={(e) => setAi({ ...ai, [k]: e.target.value })} className={textareaClass} />
                  <Counter text={ai[k]} />
                </Label>
              ))}
            </div>
          </div>
          {warnings.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!aiReady || busy} onClick={useThis}>
              {busy ? 'Saving…' : 'Use this'}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={rewrite}>
              Rewrite again
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAi(null)}>
              Back
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

const STATUS_TEXT = {
  draft: 'Not in use yet: no approved AI wording.',
  in_use: 'In use.',
  changed: 'Your words changed: the earlier AI wording is in use until you approve a new one.',
} as const;

function ProblemRow({ problem, onChanged, onEdit, onDeleted }: { problem: KnownProblem; onChanged: (p: KnownProblem) => void; onEdit: () => void; onDeleted: () => void }) {
  const [showAi, setShowAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = problemStatus(problem);

  async function changeUseFor(to: UseFor) {
    if (!(await confirmEveryone(problem.useFor, to))) return;
    setBusy(true);
    try {
      onChanged(await setProblemUseFor(problem.id, to));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Couldn’t save.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmDialog({ title: 'Delete this problem?', description: 'The next pictures stop watching for it.' }))) return;
    try {
      await deleteKnownProblem(problem.id);
      onDeleted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Couldn’t delete.');
    }
  }

  return (
    <article aria-label={problem.whatGoesWrong} className="flex flex-col gap-2 border-t border-border py-4 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[15px] font-semibold">{problem.whatGoesWrong}</span>
          <span className="text-[13px] text-muted-foreground">Should look like: {problem.shouldLookLike}</span>
          <span className="text-[12px] text-muted-foreground">
            {AREAS[problem.area]} · {SEVERITIES[problem.severity]}
          </span>
        </div>
        <select aria-label="Use it for" value={problem.useFor} disabled={busy} onChange={(e) => changeUseFor(e.target.value as UseFor)} className={selectClass}>
          {Object.entries(USE_FOR).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <p className={status === 'in_use' ? 'text-[13px] text-muted-foreground' : 'text-[13px] text-amber-700 dark:text-amber-300'}>
        {STATUS_TEXT[status]} Not checked in any picture yet.
      </p>
      <div className="flex flex-wrap gap-2">
        {problem.ai && (
          <Button size="sm" variant="ghost" aria-expanded={showAi} onClick={() => setShowAi((v) => !v)}>
            {showAi ? 'Hide what the AI reads' : 'Show what the AI reads'}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onEdit}>
          Edit
        </Button>
        <Button size="sm" variant="ghost" onClick={remove}>
          Delete
        </Button>
      </div>
      {showAi && problem.ai && (
        <dl className="grid gap-2 rounded-lg bg-secondary/60 p-3 text-[13px]">
          {AI_LABELS.map(([k, label]) => (
            <div key={k}>
              <dt className="font-semibold">{label}</dt>
              <dd>{problem.ai![k]}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}

export function KnownProblemsPage() {
  const [list, setList] = useState<KnownProblem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 'new', a problem's id, or nothing being edited.
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listKnownProblems().then(
      (l) => live && setList(l),
      (err: unknown) => live && setError(err instanceof Error ? err.message : 'Couldn’t load the known problems.')
    );
    return () => {
      live = false;
    };
  }, []);

  const replace = (p: KnownProblem) => setList((l) => (l ? (l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? p : x)) : [...l, p]) : [p]));
  const on = list?.filter((p) => p.useFor !== 'off').length ?? 0;

  return (
    // pb-24: room below the last row for the floating Help button.
    <div className="flex flex-col gap-5 px-4 pt-6 pb-24 md:px-8 lg:px-10 lg:pt-8">
      <PageHeader title="Known problems" subtitle="What usually goes wrong in AI pictures" />
      {error && (
        <p role="alert" className="rounded-xl bg-destructive/10 px-3.5 py-3 text-[14px] text-destructive">
          {error}
        </p>
      )}
      {list && (
        <SectionCard
          Icon={ShieldAlert}
          title="Known problems"
          description={`Self-checking pictures watch for these: the picture is made to avoid them, checked for them, and repaired when one is found. ${on} of ${MAX_ON} switched on.`}
          count={list.length}
        >
          <div className="flex flex-col gap-3">
            {editing === 'new' ? (
              <ProblemEditor
                problem={null}
                onCancel={() => setEditing(null)}
                onSaved={(p) => {
                  replace(p);
                  setEditing(null);
                }}
              />
            ) : (
              <Button size="sm" className="self-start" onClick={() => setEditing('new')}>
                <Plus /> Add a problem
              </Button>
            )}
            <div className="flex flex-col">
              {list.map((p) =>
                editing === p.id ? (
                  <ProblemEditor
                    key={p.id}
                    problem={p}
                    onCancel={() => setEditing(null)}
                    onSaved={(saved) => {
                      replace(saved);
                      setEditing(null);
                    }}
                  />
                ) : (
                  <ProblemRow key={p.id} problem={p} onChanged={replace} onEdit={() => setEditing(p.id)} onDeleted={() => setList((l) => l?.filter((x) => x.id !== p.id) ?? null)} />
                )
              )}
            </div>
            <p className="text-[12px] text-muted-foreground">Changes apply to the next picture. Don’t write customer details here.</p>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
