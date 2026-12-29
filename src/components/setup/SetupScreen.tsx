// src/components/setup/SetupScreen.tsx
//
// The setup screen (§167): shown on sign-in to a business that hasn't
// finished it (businesses.setup_finished_at null). Approval (§166) gives
// a business the starter catalogue and sample rates; this walks the
// owner through making them theirs, one step at a time:
//
//   1. Your business: what the quote PDF prints (name, phone, GSTIN, logo).
//   2. Your main rates: the few numbers that move a quote most.
//   3. Your catalogue: what came with the account; keep it or upload yours.
//   4. Fitting a wall: fillers and custom widths (§163).
//   5. Done.
//
// Every step can be skipped (Next doesn't require a save), and "Finish
// later" leaves for Home; the screen comes back on the next sign-in until
// the last step's "Finish". Which step was open is remembered per
// business in this browser only (a convenience); what's DONE is never
// stored here, it's the saved settings themselves.

import { useState } from 'react';
import { toast } from 'sonner';
import { Check, LayoutGrid } from 'lucide-react';
import { Button } from '../ui/button';
import { SectionCard } from '../common/SectionCard';
import { BusinessDetailsCards } from '../settings/BusinessDetailsCards';
import { FitRulesCard } from '../settings/FitRulesCard';
import { KeyRatesCard } from './KeyRatesCard';
import { useAuthStore } from '../../store/authStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useUnsavedEdits } from '../../store/unsavedEdits';
import { confirmDialog } from '../../store/confirmDialogStore';
import { keyRateSamples } from '../../lib/keyRates';
import { cn } from '@/lib/utils';

const STEPS = ['Your business', 'Your main rates', 'Your catalogue', 'Fitting a wall', 'Done'] as const;

const stepKey = (businessId: string) => `setup:step:${businessId}`;
function readStep(businessId: string | null): number {
  if (!businessId) return 0;
  try {
    const n = Number(localStorage.getItem(stepKey(businessId)));
    return Number.isInteger(n) && n >= 0 && n < STEPS.length ? n : 0;
  } catch {
    return 0;
  }
}
function writeStep(businessId: string | null, n: number) {
  if (!businessId) return;
  try {
    localStorage.setItem(stepKey(businessId), String(n));
  } catch {
    // Blocked storage: the screen just opens at step 1 next time.
  }
}

function CatalogueStep({ onOpenCatalogue }: { onOpenCatalogue: () => void }) {
  const cabinets = useLayoutStore((s) => s.cabinetCatalog.length);
  const appliances = useLayoutStore((s) => s.applianceCatalog.length);
  return (
    <SectionCard Icon={LayoutGrid} title="Your catalogue" description="The cabinets and appliances you pick from when designing.">
      <p className="text-[15px]">
        Your account came with <span className="font-semibold">{cabinets} cabinets</span> and <span className="font-semibold">{appliances} appliances</span> in
        standard sizes, so you can design straight away.
      </p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-muted-foreground">
        <li>Appliance prices are samples: set yours before quoting with them.</li>
        <li>Have your own list in Excel? Upload it on the Catalogue page (Bulk edit via Excel), and tick “Replace my whole list” to use only yours.</li>
      </ul>
      <Button variant="outline" size="touch" className="self-start" onClick={onOpenCatalogue}>
        Open the catalogue
      </Button>
      <span className="text-[13px] text-muted-foreground">This leaves setup; it opens again next time you sign in.</span>
    </SectionCard>
  );
}

function DoneStep() {
  const profile = useAuthStore((s) => s.businessProfile);
  const rates = useLayoutStore((s) => s.rateCard);
  const checkedRates = useLayoutStore((s) => s.checkedRates);
  const fitRules = useLayoutStore((s) => s.fitRules);
  const rows = [
    { label: 'Business details', done: Boolean(profile?.phone) },
    { label: 'Main rates', done: keyRateSamples(rates, checkedRates).length === 0 },
    { label: 'Fitting a wall', done: fitRules !== null },
  ];
  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-card p-5 shadow-card">
      <h2 className="text-xl font-semibold">You're ready to design</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2.5 text-[15px]">
            <span className={cn('flex size-6 items-center justify-center rounded-full text-xs font-bold', r.done ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground')}>
              {r.done ? <Check className="size-3.5" /> : ''}
            </span>
            {r.label}
            {!r.done && <span className="text-[13px] text-muted-foreground">: not yet; Settings and Rate card have it any time</span>}
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-muted-foreground">
        Colleagues: ask them to sign up with your business name, then tell us, and we'll add them to your business.
      </p>
    </section>
  );
}

export function SetupScreen({ onLater, onDone, onOpenCatalogue }: { onLater: () => void; onDone: () => void; onOpenCatalogue: () => void }) {
  const businessId = useAuthStore((s) => s.businessId);
  const businessName = useAuthStore((s) => s.businessName);
  const finishSetup = useAuthStore((s) => s.finishSetup);
  const [step, setStepState] = useState(() => readStep(businessId));
  const [finishing, setFinishing] = useState(false);
  // Leaving a step (Next, Back, a step dot, Finish later) with an edit
  // not saved asks first: the cards keep their own drafts, which go when
  // the step does.
  async function leaveStep(): Promise<boolean> {
    if (Object.keys(useUnsavedEdits.getState().cards).length === 0) return true;
    const ok = await confirmDialog({
      title: 'Leave without saving?',
      description: 'You changed something on this step but didn’t press Save. Go back and press Save to keep it.',
      confirmLabel: 'Leave without saving',
      cancelLabel: 'Stay',
    });
    if (ok) useUnsavedEdits.getState().clear();
    return ok;
  }
  const setStep = async (n: number) => {
    if (!(await leaveStep())) return;
    setStepState(n);
    writeStep(businessId, n);
    window.scrollTo(0, 0);
  };
  const later = async () => {
    if (await leaveStep()) onLater();
  };
  const last = step === STEPS.length - 1;

  async function finish() {
    setFinishing(true);
    try {
      await finishSetup();
      onDone();
    } catch (err) {
      toast.error("Couldn't finish setup", { description: err instanceof Error ? err.message : undefined });
      setFinishing(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 md:py-10">
        <header className="flex flex-col gap-1">
          <p className="text-[13px] font-semibold text-muted-foreground">
            Setting up{businessName ? ` ${businessName}` : ''} · step {step + 1} of {STEPS.length}
          </p>
          <h1 className="text-[28px] font-extrabold tracking-[-0.03em]">{STEPS[step]}</h1>
        </header>

        <ol aria-label="Setup steps" className="flex gap-1.5">
          {STEPS.map((s, i) => (
            <li key={s} className="flex-1">
              <button
                type="button"
                aria-label={`Step ${i + 1}: ${s}`}
                aria-current={i === step ? 'step' : undefined}
                onClick={() => setStep(i)}
                className={cn('h-1.5 w-full rounded-full', i <= step ? 'bg-primary' : 'bg-secondary')}
              />
            </li>
          ))}
        </ol>

        {step === 0 && <BusinessDetailsCards />}
        {step === 1 && <KeyRatesCard />}
        {step === 2 && <CatalogueStep onOpenCatalogue={onOpenCatalogue} />}
        {step === 3 && <FitRulesCard />}
        {step === 4 && <DoneStep />}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <Button variant="ghost" size="touch" onClick={later}>
            Finish later
          </Button>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="outline" size="touch" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            {last ? (
              <Button size="touch" onClick={finish} disabled={finishing}>
                {finishing ? 'Finishing…' : 'Finish and start designing'}
              </Button>
            ) : (
              <Button size="touch" onClick={() => setStep(step + 1)}>
                Next
              </Button>
            )}
          </div>
        </footer>
        {!last && <p className="text-[13px] text-muted-foreground">Nothing here is required: Next skips a step, and you can change all of it later in Settings and Rate card.</p>}
      </div>
    </div>
  );
}
