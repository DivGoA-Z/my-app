// src/components/settings/FitRulesCard.tsx
//
// Settings → Fitting a wall (§163): how the design assistant makes up a
// wall length the catalogue widths don't fill exactly. A business-level
// choice (how its workshop works), asked in Getting started and editable
// here; the defaults (100 mm filler, custom widths 300–1,000 mm) apply
// until it is saved.

import { useState } from 'react';
import { toast } from 'sonner';
import { Ruler } from 'lucide-react';
import { SectionCard } from '../common/SectionCard';
import { NumberField } from '../common/EditPanel';
import { Button } from '../ui/button';
import { useLayoutStore } from '../../store/layoutStore';
import { useUnsavedEdits } from '../../store/unsavedEdits';
import { DEFAULT_FIT_RULES, fitRulesProblem, type FitRules } from '../../lib/fitWall';

export function FitRulesCard() {
  const stored = useLayoutStore((s) => s.fitRules);
  const saveFitRules = useLayoutStore((s) => s.saveFitRules);
  const [draft, setDraft] = useState<FitRules | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = draft ?? stored ?? DEFAULT_FIT_RULES;
  const problem = fitRulesProblem(shown);
  const mark = useUnsavedEdits((s) => s.mark);
  const edit = (patch: Partial<FitRules>) => {
    setDraft({ ...shown, ...patch });
    mark('fitRules', true);
  };

  async function save() {
    setBusy(true);
    try {
      await saveFitRules(shown);
      setDraft(null);
      mark('fitRules', false);
      toast.success('Saved', { description: 'New wall runs will be fitted this way.' });
    } catch (err) {
      toast.error("Couldn't save", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      Icon={Ruler}
      title="Fitting a wall"
      description="When your catalogue widths don't add up to a wall exactly: first a filler strip, then one unit made to a custom width."
    >
      <div className="flex flex-col gap-3">
        {!stored && !draft && <p className="text-[13px] text-muted-foreground">Using the usual settings. Change them, or press Save to keep them.</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <NumberField label="Filler up to" unit="mm" min={0} value={shown.fillerMaxMm} onChange={(fillerMaxMm) => edit({ fillerMaxMm })} />
          <NumberField label="Custom width from" unit="mm" min={0} value={shown.customWidthMinMm} onChange={(customWidthMinMm) => edit({ customWidthMinMm })} />
          <NumberField label="Custom width up to" unit="mm" min={0} value={shown.customWidthMaxMm} onChange={(customWidthMaxMm) => edit({ customWidthMaxMm })} />
        </div>
        {problem && <p className="text-xs text-destructive">{problem}</p>}
        {(draft || !stored) && (
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={busy || !!problem}>
              Save
            </Button>
            {draft && (
              <Button size="sm" variant="ghost" onClick={() => {
                  setDraft(null);
                  mark('fitRules', false);
                }} disabled={busy}>
                Cancel
              </Button>
            )}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
