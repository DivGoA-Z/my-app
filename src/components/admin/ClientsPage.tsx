// src/components/admin/ClientsPage.tsx
//
// The software owner's Clients page (§170): every business (client), with
// the AI services it may use, switched on or off here (Help assistant, AI
// pictures, design agent), who it is (approved when, how many logins,
// setup finished), and its AI usage and limits. The limits sections used
// to be on the Usage page (§132, §136) and moved here unchanged, so one
// page controls each client; Usage now shows a business its own numbers.
// New businesses start with every service OFF (the owner's call, 1 Jan
// 2027). §171 added a fourth, Self-checking pictures, under AI pictures,
// and beside each token limit what it means in pictures. Every call is a database function that checks is_super_admin()
// itself: the page being hidden from others is convenience, not the guard.

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Building2, Gauge, Images, RotateCcw } from 'lucide-react';
import { PageHeader } from '../shell/AppShell';
import { SectionCard } from '../common/SectionCard';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { BusinessImages } from './BusinessImages';
import { cn } from '@/lib/utils';
import { tokenLimitInPictures, TYPICAL_TOKENS } from '../../lib/pictureCheck/limits';
import {
  fetchUsageOverview,
  LIMIT_KEYS,
  parseLimit,
  saveBusinessLimits,
  saveAiServices,
  saveDefaultLimits,
  AI_SERVICES,
  type AiServiceKey,
  type AiServices,
  shortCount,
  type BusinessUsage,
  type LimitKey,
  type Limits,
  type UsageOverview,
} from '../../lib/usageAdmin';

const ROWS = [
  { label: 'Images', keys: ['images_per_day', 'images_per_week', 'images_per_month'] as LimitKey[] },
  { label: 'Tokens', keys: ['tokens_per_day', 'tokens_per_week', 'tokens_per_month'] as LimitKey[] },
];
const PERIODS = ['Per day', 'Per week', 'Per month'];

type Draft = Record<LimitKey, string>;
const toDraft = (l: Limits | null): Draft => Object.fromEntries(LIMIT_KEYS.map((k) => [k, l?.[k] == null ? '' : String(l[k])])) as Draft;

// Draft → limits, or the first field that isn't a whole number.
function fromDraft(d: Draft): Limits | { bad: LimitKey } {
  const out = {} as Limits;
  for (const k of LIMIT_KEYS) {
    const v = parseLimit(d[k]);
    if (v === undefined) return { bad: k };
    out[k] = v;
  }
  return out;
}

type Typical = { checked: number; quick: number };

// §171: a token limit in pictures, or nothing for no limit.
function TokenMeaning({ limit, typical }: { limit: number | null; typical: Typical }) {
  return <span className="text-[11px] leading-tight text-muted-foreground">{limit === null ? '' : tokenLimitInPictures(limit, typical)}</span>;
}

// `fallback`: what a blank field means (a business's default), for the
// pictures line under the token fields.
function LimitGrid({
  draft,
  onChange,
  placeholders,
  typical = TYPICAL_TOKENS,
  fallback,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  placeholders: Record<LimitKey, string>;
  typical?: Typical;
  fallback?: Limits;
}) {
  return (
    <div className="grid grid-cols-[auto_repeat(3,minmax(0,1fr))] items-center gap-x-3 gap-y-2 text-[13px]">
      <span />
      {PERIODS.map((p) => (
        <span key={p} className="font-semibold text-muted-foreground">
          {p}
        </span>
      ))}
      {ROWS.map((row) => (
        <div key={row.label} className="contents">
          <span className="font-semibold">{row.label}</span>
          {row.keys.map((k, i) => (
            <Input
              key={k}
              inputMode="numeric"
              value={draft[k]}
              placeholder={placeholders[k]}
              aria-label={`${row.label} ${PERIODS[i].toLowerCase()}`}
              onChange={(e) => onChange({ ...draft, [k]: e.target.value })}
              className="h-10 text-[14px] tabular-nums"
            />
          ))}
        </div>
      ))}
      <span />
      {ROWS[1].keys.map((k) => {
        const typed = parseLimit(draft[k]);
        return <TokenMeaning key={k} limit={typed === undefined ? null : (typed ?? fallback?.[k] ?? null)} typical={typical} />;
      })}
    </div>
  );
}

const usedOf = (b: BusinessUsage, k: LimitKey): number => {
  const [kind, , period] = k.split('_') as ['images' | 'tokens', 'per', 'day' | 'week' | 'month'];
  return b.used[`${kind}_${period}`];
};

// "3 / 20", red when at or over the limit.
function UsedCell({ b, k }: { b: BusinessUsage; k: LimitKey }) {
  const used = usedOf(b, k);
  const limit = b.limits[k];
  const over = limit !== null && used >= limit;
  return (
    <span className={over ? 'font-semibold text-destructive' : ''}>
      {shortCount(used)}
      <span className="text-muted-foreground"> / {limit === null ? '∞' : shortCount(limit)}</span>
    </span>
  );
}

function BusinessRow({ b, defaults, onSaved }: { b: BusinessUsage; defaults: Limits; onSaved: () => void }) {
  const [services, setServices] = useState<AiServices>(b.services);
  const [switching, setSwitching] = useState<AiServiceKey | null>(null);

  async function toggle(key: AiServiceKey) {
    const on = !services[key];
    const label = AI_SERVICES.find((s) => s.key === key)!.label;
    setSwitching(key);
    try {
      setServices(await saveAiServices(b.id, { [key]: on }));
      toast.success(`${label} ${on ? 'on' : 'off'} for ${b.name}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Couldn’t save.');
    } finally {
      setSwitching(null);
    }
  }

  const [editing, setEditing] = useState(false);
  // §136: this business's AI images, loaded when opened.
  const [showImages, setShowImages] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(b.own));
  const [saving, setSaving] = useState(false);
  const placeholders = Object.fromEntries(
    LIMIT_KEYS.map((k) => [k, defaults[k] === null ? 'no limit' : `${defaults[k]!.toLocaleString('en-IN')} (default)`])
  ) as Record<LimitKey, string>;

  async function save(next: Draft) {
    const limits = fromDraft(next);
    if ('bad' in limits) {
      toast.error('Limits must be whole numbers (or blank for the default).');
      return;
    }
    setSaving(true);
    try {
      await saveBusinessLimits(b.id, limits);
      toast.success(`Limits saved for ${b.name}.`);
      setEditing(false);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Couldn’t save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <article aria-label={b.name} className="flex flex-col gap-3 border-t border-border py-4 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[17px] font-semibold">{b.name}</span>
        <span className="text-[12px] text-muted-foreground">
          {[
            b.createdAt ? `Approved ${new Date(b.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : null,
            `${b.members} ${b.members === 1 ? 'login' : 'logins'}`,
            b.setupFinished ? 'Setup finished' : 'Setup not finished',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      {/* §170: the AI services this client may use. The database enforces them. */}
      {b.isDemo ? (
        <p className="text-[13px] text-muted-foreground">The public demo: AI services are always off here.</p>
      ) : (
        <div role="group" aria-label={`AI services for ${b.name}`} className="grid gap-2 sm:grid-cols-3">
          {AI_SERVICES.map((s) => (
            <ServiceSwitch
              key={s.key}
              label={s.label}
              hint={s.hint}
              on={services[s.key]}
              busy={switching === s.key}
              onToggle={() => toggle(s.key)}
              className={s.under ? 'sm:col-start-2' : undefined}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex min-w-40 flex-col">
          <span className="text-[13px] font-semibold">AI usage</span>
          <span className="text-[12px] text-muted-foreground">{b.own ? 'Own limits' : 'Default limits'}</span>
        </div>
        <div className="grid flex-1 grid-cols-[auto_repeat(3,minmax(4.5rem,1fr))] gap-x-4 gap-y-1 text-[13px] tabular-nums">
          <span />
          <span className="text-muted-foreground">Today</span>
          <span className="text-muted-foreground">This week</span>
          <span className="text-muted-foreground">This month</span>
          {ROWS.map((row) => (
            <div key={row.label} className="contents">
              <span className="font-semibold">{row.label}</span>
              {row.keys.map((k) => (
                <UsedCell key={k} b={b} k={k} />
              ))}
            </div>
          ))}
          <span />
          {ROWS[1].keys.map((k) => (
            <TokenMeaning key={k} limit={b.limits[k]} typical={b.typicalTokens} />
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setDraft(toDraft(b.own));
            setEditing((e) => !e);
          }}
        >
          {editing ? 'Cancel' : 'Edit limits'}
        </Button>
        <Button variant={showImages ? 'secondary' : 'outline'} size="sm" aria-expanded={showImages} onClick={() => setShowImages((v) => !v)}>
          <Images /> {showImages ? 'Hide images' : 'Images'}
        </Button>
      </div>
      {editing && (
        <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-3">
          <LimitGrid draft={draft} onChange={setDraft} placeholders={placeholders} typical={b.typicalTokens} fallback={defaults} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={saving} onClick={() => save(draft)}>
              {saving ? 'Saving…' : 'Save limits'}
            </Button>
            <Button size="sm" variant="ghost" disabled={saving || !b.own} onClick={() => save(toDraft(null))}>
              <RotateCcw /> Use defaults
            </Button>
            <span className="self-center text-[12px] text-muted-foreground">Blank = use the default.</span>
          </div>
        </div>
      )}
      {showImages && <BusinessImages businessId={b.id} businessName={b.name} />}
    </article>
  );
}

// One service's on/off switch. A real switch (role="switch"), saved the
// moment it's pressed: there's no Save for these.
function ServiceSwitch({
  label,
  hint,
  on,
  busy,
  onToggle,
  className,
}: {
  label: string;
  hint: string;
  on: boolean;
  busy: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={onToggle}
      className={cn(
        'flex items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60',
        on ? 'border-primary/40 bg-accent' : 'border-border bg-card',
        className
      )}
    >
      <span className={cn('mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors', on ? 'bg-primary' : 'bg-secondary')}>
        <span className={cn('size-4 rounded-full bg-white shadow transition-transform', on && 'translate-x-4')} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[14px] font-semibold">
          {label} <span className={cn('text-[12px] font-semibold', on ? 'text-primary' : 'text-muted-foreground')}>{on ? 'On' : 'Off'}</span>
        </span>
        <span className="text-[12px] text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}


export function ClientsPage() {
  return (
    // pb-24: room below the last row for the floating Help button.
    <div className="flex flex-col gap-5 px-4 pt-6 pb-24 md:px-8 lg:px-10 lg:pt-8">
      <PageHeader title="Clients" subtitle="AI services and limits for every business" />
      <AllBusinesses />
    </div>
  );
}

// The software owner's sections (§132), moved here from Usage (§170).
function AllBusinesses() {
  const [data, setData] = useState<UsageOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [defaultsDraft, setDefaultsDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    fetchUsageOverview().then(
      (d) => live && (setData(d), setError(null)),
      (err: unknown) => live && setError(err instanceof Error ? err.message : 'Couldn’t load usage.')
    );
    return () => {
      live = false;
    };
  }, [reload]);

  const draft = defaultsDraft ?? toDraft(data?.defaults ?? null);
  const dirty = defaultsDraft !== null;

  async function saveDefaults() {
    const limits = fromDraft(draft);
    if ('bad' in limits) {
      toast.error('Limits must be whole numbers (or blank for no limit).');
      return;
    }
    setSaving(true);
    try {
      await saveDefaultLimits(limits);
      toast.success('Default limits saved. They apply to every business without its own.');
      setDefaultsDraft(null);
      setReload((n) => n + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Couldn’t save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="rounded-xl bg-destructive/10 px-3.5 py-3 text-[14px] text-destructive">
          {error}
        </p>
      )}
      {data && (
        <>
          <SectionCard
            Icon={Gauge}
            title="Default limits"
            description="For every business without its own limits. Images = Make image; tokens = Help questions and images together (a Help question is ~7,500 tokens; a checked picture ~100,000, a quick one ~20,000). Blank = no limit. Days, weeks (from Monday) and months are in India time."
          >
            <div className="flex flex-col gap-3">
              <LimitGrid draft={draft} onChange={setDefaultsDraft} placeholders={Object.fromEntries(LIMIT_KEYS.map((k) => [k, 'no limit'])) as Record<LimitKey, string>} />
              <div className="flex gap-2">
                <Button size="sm" disabled={!dirty || saving} onClick={saveDefaults}>
                  {saving ? 'Saving…' : 'Save defaults'}
                </Button>
                {dirty && (
                  <Button size="sm" variant="ghost" onClick={() => setDefaultsDraft(null)}>
                    Discard
                  </Button>
                )}
              </div>
            </div>
          </SectionCard>
          <SectionCard
            Icon={Building2}
            title="Clients"
            description="Each business you've approved: which AI services it may use (saved as you switch), and its AI usage against its limits. Red = at the limit: it can't use that service until the period resets."
            count={data.businesses.length}
          >
            <div className="flex flex-col">
              {data.businesses.map((b) => (
                <BusinessRow key={`${b.id}-${reload}`} b={b} defaults={data.defaults} onSaved={() => setReload((n) => n + 1)} />
              ))}
            </div>
          </SectionCard>
        </>
      )}
    </>
  );
}
