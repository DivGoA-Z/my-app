// src/components/setup/KeyRatesCard.tsx
//
// "Your main rates" on the setup screen (§167): the numbers that move a
// quote most, in the units the trade buys in (board per 8 × 4 sheet),
// written into the rate card (lib/keyRates.ts). Everything else stays on
// the Rate card page, at its sample value until changed there. Saving
// unchanged numbers writes nothing, so the sample-rates banner stays.

import { useState } from 'react';
import { toast } from 'sonner';
import { IndianRupee } from 'lucide-react';
import { SectionCard } from '../common/SectionCard';
import { NumberField } from '../common/EditPanel';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { useLayoutStore } from '../../store/layoutStore';
import { useUnsavedEdits } from '../../store/unsavedEdits';
import { applyKeyRates, keyRatesChanged, keyRatesOf, perSqM, type KeyRates } from '../../lib/keyRates';
import { MATERIAL_RATE_LABELS, sampleRates } from '../../types/rates';
import { keyRateSamples } from '../../lib/keyRates';

export function KeyRatesCard() {
  const card = useLayoutStore((s) => s.rateCard);
  const loading = useLayoutStore((s) => s.isInventoryLoading);
  const checkedRates = useLayoutStore((s) => s.checkedRates);
  const otherSamples = sampleRates(card, checkedRates).length - keyRateSamples(card, checkedRates).length;
  const updateRateCard = useLayoutStore((s) => s.updateRateCard);
  const [draft, setDraft] = useState<KeyRates | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = draft ?? keyRatesOf(card);
  const mark = useUnsavedEdits((s) => s.mark);
  const edit = (patch: Partial<KeyRates>) => {
    const next = { ...shown, ...patch };
    setDraft(next);
    mark('rates', keyRatesChanged(card, next));
  };
  const dirty = draft !== null && keyRatesChanged(card, draft);
  const bad = [shown.siteLabourPerSqFt, shown.fabricationPerCabinet, shown.hingePerPiece, shown.channelPerPair, ...Object.values(shown.boardPerSheet)].some(
    (n) => !Number.isFinite(n) || n < 0
  );

  async function save() {
    setSaving(true);
    try {
      await updateRateCard(applyKeyRates(card, shown));
      setDraft(null);
      mark('rates', false);
      toast.success('Rates saved', { description: 'Open quotes use them now.' });
    } catch (err) {
      toast.error("Couldn't save", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionCard
      Icon={IndianRupee}
      title="Your main rates"
      description="What these cost YOU to buy or pay. Your margin is added per customer, on the quote."
    >
      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <>
          {keyRateSamples(card, checkedRates).length > 0 && (
            <p className="rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-foreground">
              Still sample numbers: {keyRateSamples(card, checkedRates).map((r) => r.label).join(', ')}. Change them to yours.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField label="Site installation labour" prefix="₹" unit="per sq ft" min={0} value={shown.siteLabourPerSqFt} onChange={(siteLabourPerSqFt) => edit({ siteLabourPerSqFt })} />
            <NumberField label="Workshop fabrication" prefix="₹" unit="per cabinet" min={0} value={shown.fabricationPerCabinet} onChange={(fabricationPerCabinet) => edit({ fabricationPerCabinet })} />
            <NumberField label="Hinge" prefix="₹" unit="each" min={0} value={shown.hingePerPiece} onChange={(hingePerPiece) => edit({ hingePerPiece })} hint="One hinge, not a pair." />
            <NumberField label="Drawer channel" prefix="₹" unit="per pair" min={0} value={shown.channelPerPair} onChange={(channelPerPair) => edit({ channelPerPair })} hint="A pair of runners: one drawer." />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold">Board, per 8 × 4 ft sheet</span>
            <div className="grid gap-4 sm:grid-cols-2">
              {card.boards.map((b) => {
                const sheet = shown.boardPerSheet[b.id] ?? 0;
                return (
                  <NumberField
                    key={b.id}
                    label={`${MATERIAL_RATE_LABELS[b.material]} ${b.thicknessMm} mm`}
                    prefix="₹"
                    unit="per sheet"
                    min={0}
                    value={sheet}
                    onChange={(n) => edit({ boardPerSheet: { ...shown.boardPerSheet, [b.id]: n } })}
                    hint={`₹${perSqM(sheet).toLocaleString('en-IN')} per m² on the Rate card`}
                  />
                );
              })}
            </div>
          </div>
          <p className="text-[13px] text-muted-foreground">
            Baskets, corner fittings, glass, edge banding and the rest are on the Rate card page.
            {otherSamples > 0 && ` ${otherSamples} of them are still sample prices; the Rate card lists them.`}
          </p>
          <Button size="touch" className="self-start" onClick={save} disabled={!dirty || saving || bad}>
            {saving ? 'Saving…' : 'Save rates'}
          </Button>
        </>
      )}
    </SectionCard>
  );
}
