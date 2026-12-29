// src/components/admin/SignupsPage.tsx
//
// The software owner's Sign-ups page (§166): everyone waiting for access,
// approved with one click instead of a line in the SQL editor. Approval
// stays a person's decision (AFTER_FIRST_CUSTOMERS.md, "hand-onboard
// first"). Each person becomes either a NEW business (the starter
// catalogue copied in, they're its owner) or a member of one that exists.
// Joining defaults to off even when the typed business name matches one:
// anyone can type any name, and a member sees all of that business's
// customers and quotes, so it's confirmed first.

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { MailWarning, UserPlus } from 'lucide-react';
import { PageHeader } from '../shell/AppShell';
import { SectionCard } from '../common/SectionCard';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { confirmDialog } from '../../store/confirmDialogStore';
import { approveSignup, fetchWaitingSignups, matchingBusiness, type BusinessChoice, type WaitingSignup } from '../../lib/signups';
import { formatShortDate } from '../customers/customerData';

type Choice = { kind: 'new'; name: string } | { kind: 'join'; businessId: string };

function SignupCard({ s, businesses, onApproved }: { s: WaitingSignup; businesses: BusinessChoice[]; onApproved: (userId: string) => void }) {
  const suggested = matchingBusiness(s, businesses);
  const [choice, setChoice] = useState<Choice>({ kind: 'new', name: s.businessName ?? '' });
  const [busy, setBusy] = useState(false);
  const joining = choice.kind === 'join' ? businesses.find((b) => b.id === choice.businessId) : undefined;
  const who = s.name || s.email;

  async function approve() {
    if (choice.kind === 'join') {
      if (!joining) return;
      const ok = await confirmDialog({
        title: `Add ${who} to ${joining.name}?`,
        description: `They'll see and change all of ${joining.name}'s customers, designs, quotes and catalogue. Only do this if ${joining.name} has asked for them.`,
        confirmLabel: `Add to ${joining.name}`,
        destructive: false,
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await approveSignup(s.userId, choice.kind === 'new' ? { kind: 'new', name: choice.name } : { kind: 'join', businessId: choice.businessId });
      toast.success(choice.kind === 'new' ? `${who} approved` : `${who} added to ${joining?.name}`, {
        description: 'They can press Check again, or sign in, to start.',
      });
      onApproved(s.userId);
    } catch (err) {
      toast.error("Couldn't approve", { description: err instanceof Error ? err.message : undefined });
      setBusy(false);
    }
  }

  return (
    <article aria-label={`Sign-up: ${s.email}`} className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold">{s.name || 'No name given'}</p>
          <p className="truncate text-[13px] text-muted-foreground">{s.email}</p>
        </div>
        <span className="text-[13px] text-muted-foreground">Signed up {formatShortDate(s.signedUpAt)}</span>
      </div>
      <p className="text-[13px]">
        Business name they typed: <span className="font-semibold">{s.businessName || '(left blank)'}</span>
      </p>
      {!s.emailConfirmed && (
        <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-foreground">
          <MailWarning className="mt-0.5 size-4 shrink-0" />
          They haven't confirmed their email yet, so they can't sign in until they click the link in it. You can still approve them now.
        </p>
      )}

      <fieldset className="flex flex-col gap-2.5">
        <legend className="sr-only">How to approve {who}</legend>
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="radio"
            className="mt-1"
            checked={choice.kind === 'new'}
            onChange={() => setChoice({ kind: 'new', name: s.businessName ?? '' })}
          />
          <span className="flex flex-1 flex-col gap-1.5">
            <span className="font-medium">A new business</span>
            {choice.kind === 'new' && (
              <Input
                aria-label="New business name"
                value={choice.name}
                placeholder={s.email}
                onChange={(e) => setChoice({ kind: 'new', name: e.target.value })}
                className="h-10 max-w-sm"
              />
            )}
            <span className="text-[13px] text-muted-foreground">Gets its own copy of the starter catalogue. Blank name: their email.</span>
          </span>
        </label>
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="radio"
            className="mt-1"
            checked={choice.kind === 'join'}
            disabled={businesses.length === 0}
            onChange={() => setChoice({ kind: 'join', businessId: suggested?.id ?? businesses[0]?.id ?? '' })}
          />
          <span className="flex flex-1 flex-col gap-1.5">
            <span className="font-medium">Joins an existing business</span>
            {choice.kind === 'join' && (
              <select
                aria-label="Business to join"
                value={choice.businessId}
                onChange={(e) => setChoice({ kind: 'join', businessId: e.target.value })}
                className="h-10 max-w-sm rounded-[10px] border border-input bg-card px-3 text-sm"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            {suggested && choice.kind === 'new' && (
              <span className="text-[13px] text-muted-foreground">
                “{suggested.name}” already exists: a colleague? Only add them if that business asked.
              </span>
            )}
          </span>
        </label>
      </fieldset>

      <Button size="touch" className="self-start" disabled={busy || (choice.kind === 'join' && !joining)} onClick={approve}>
        {busy ? 'Approving…' : choice.kind === 'new' ? 'Approve as a new business' : `Add to ${joining?.name ?? 'business'}`}
      </Button>
    </article>
  );
}

export function SignupsPage() {
  const [data, setData] = useState<{ waiting: WaitingSignup[]; businesses: BusinessChoice[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchWaitingSignups().then(
      (d) => live && setData(d),
      (err) => live && setError(err instanceof Error ? err.message : String(err))
    );
    return () => {
      live = false;
    };
  }, []);

  const approved = (userId: string) => setData((d) => (d ? { ...d, waiting: d.waiting.filter((w) => w.userId !== userId) } : d));

  return (
    <div className="flex flex-col gap-6 px-4 py-6 md:px-8 lg:px-10 lg:py-8">
      <PageHeader title="Sign-ups" subtitle="People waiting for access" />
      <div className="flex max-w-2xl flex-col gap-6">
        <SectionCard Icon={UserPlus} title="Waiting" description="Approve each person as a new business, or add them to one that exists." count={data?.waiting.length}>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {!data && !error && <Skeleton className="h-32 w-full" />}
          {data && data.waiting.length === 0 && <p className="text-sm text-muted-foreground">Nobody is waiting.</p>}
          {data?.waiting.map((s) => <SignupCard key={s.userId} s={s} businesses={data.businesses} onApproved={approved} />)}
        </SectionCard>
      </div>
    </div>
  );
}
