// src/components/inspector/SlabOverhangControl.tsx
//
// Countertop overhang per side (§159) on a unit that carries a slab, as
// you stand facing its front, 20 mm unless set. On an island unit, one
// button puts a 300 mm seating overhang on every free back of the island
// (lib/island.ts), for stools to tuck under.

import { useLayoutStore } from '../../store/layoutStore';
import { Button } from '../ui/button';
import { carriesCountertop, COUNTERTOP_OVERHANG_MM } from '../../lib/cabinetGeometry';
import { isIslandUnit, seatingOverhangPatches } from '../../lib/island';
import { SEATING_OVERHANG_MM, type OwnSide } from '../../lib/countertop';
import { stoolsAlongIsland } from '../../lib/seating';
import { toast } from 'sonner';
import type { PlacedCabinetItem } from '../../types/cabinet';

const SIDES: [OwnSide, string][] = [
  ['front', 'Front'],
  ['back', 'Back'],
  ['left', 'Left'],
  ['right', 'Right'],
];

export function SlabOverhangControl({ cabinet }: { cabinet: PlacedCabinetItem }) {
  const cabinets = useLayoutStore((s) => s.cabinets);
  const dims = useLayoutStore((s) => s.currentLayout?.dimensions);
  const updateCabinet = useLayoutStore((s) => s.updateCabinet);
  const appliances = useLayoutStore((s) => s.appliances);
  const catalog = useLayoutStore((s) => s.applianceCatalog);
  const addAppliance = useLayoutStore((s) => s.addAppliance);
  const layoutId = useLayoutStore((s) => s.currentLayout?.id ?? '');
  if (!dims || !carriesCountertop(cabinet)) return null;
  const stored = cabinets.find((c) => c.id === cabinet.id) ?? cabinet;
  const island = isIslandUnit(stored, dims);

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold">Countertop overhang (mm)</span>
      <div className="grid grid-cols-4 gap-1.5">
        {SIDES.map(([side, label]) => (
          <label key={side} className="flex flex-col gap-1 text-xs text-muted-foreground">
            {label}
            <input
              type="number"
              min={0}
              step={10}
              value={stored.slabOverhang?.[side] ?? COUNTERTOP_OVERHANG_MM}
              onChange={(e) => updateCabinet(stored.id, { slabOverhang: { ...stored.slabOverhang, [side]: Math.max(0, Number(e.target.value)) } })}
              className="h-9 w-full rounded-lg border border-input bg-card px-2 text-sm text-foreground"
            />
          </label>
        ))}
      </div>
      {island && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            for (const p of seatingOverhangPatches(stored, cabinets, dims)) updateCabinet(p.id, { slabOverhang: p.slabOverhang });
          }}
        >
          Seating overhang on this island ({SEATING_OVERHANG_MM} mm at the back)
        </Button>
      )}
      {/* §160: stools tucked under the seating overhang, ~600 mm apart. */}
      {island && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const r = stoolsAlongIsland({ unit: stored, cabinets, appliances, catalog, dims, layoutId });
            if (r.problem) return toast.error(r.problem);
            for (const a of r.placed) addAppliance(a);
            toast.success(r.placed.length ? `Added ${r.placed.length} stool${r.placed.length === 1 ? '' : 's'} along the seating side.` : 'There are stools there already.');
          }}
        >
          Add stools along the seating side
        </Button>
      )}
    </div>
  );
}
