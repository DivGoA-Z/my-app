// src/components/toolbar/SurfacePatchesPanel.tsx
//
// Surfaces → Patches (§158): areas of another finish on a wall, the floor
// or the ceiling. Each is a rectangle, typed as a person measures it (on
// a wall: from the LEFT corner as you face it, and up from the floor),
// with a Backsplash preset that fills exactly between the counter and the
// wall cabinets. Priced on its visible area (lib/surfacePatches.ts).

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { useLayoutStore } from '../../store/layoutStore';
import { usePhysicalCabinets } from '../../hooks/usePhysicalCabinets';
import { SurfaceFinishPicker } from './SurfaceFinishPicker';
import { backsplashPreset, patchVisibleSqM, surfaceLengthMm, wallXFromLeft } from '../../lib/surfacePatches';
import type { PatchSurface, SurfacePatch, WallOrientation } from '../../types/layout';

const SURFACE_LABELS: Record<PatchSurface, string> = {
  floor: 'Floor',
  ceiling: 'Ceiling',
  north: 'North wall',
  east: 'East wall',
  south: 'South wall',
  west: 'West wall',
};
const isWall = (s: PatchSurface): s is WallOrientation => s !== 'floor' && s !== 'ceiling';

interface Draft {
  id: string;
  surface: PatchSurface;
  label: string;
  // Walls: from the left as you face it, and up from the floor.
  // Floor/ceiling: from the west wall, and from the north wall.
  aMm: number;
  bMm: number;
  widthMm: number;
  heightMm: number;
  finishId?: string;
  colorOverride?: string | null;
}

function NumberBox({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <input type="number" step={10} min={0} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-card px-2 text-sm text-foreground" />
    </label>
  );
}

export function SurfacePatchesPanel() {
  const layout = useLayoutStore((s) => s.currentLayout);
  const setSurfacePatches = useLayoutStore((s) => s.setSurfacePatches);
  const finishes = useLayoutStore((s) => s.finishes);
  const appliances = useLayoutStore((s) => s.appliances);
  const cabinets = usePhysicalCabinets();
  const [draft, setDraft] = useState<Draft | null>(null);
  if (!layout) return null;
  const patches = layout.surfacePatches ?? [];
  const dims = layout.dimensions;
  const surfaces = (['north', 'east', 'south', 'west', 'floor', 'ceiling'] as PatchSurface[]).filter(
    (s) => !isWall(s) || !layout.walls.find((w) => w.orientation === s)?.open
  );

  function toDraft(p: SurfacePatch): Draft {
    const a = isWall(p.surface) ? (p.surface === 'north' || p.surface === 'east' ? p.xMm : surfaceLengthMm(p.surface, dims) - p.xMm - p.widthMm) : p.xMm;
    return { id: p.id, surface: p.surface, label: p.label ?? '', aMm: a, bMm: p.yMm, widthMm: p.widthMm, heightMm: p.heightMm, finishId: p.finishId, colorOverride: p.colorOverride };
  }

  function startNew() {
    const surface = surfaces[0] ?? 'floor';
    const b = isWall(surface) ? backsplashPreset(surface, layout!, cabinets) : null;
    setDraft({
      id: crypto.randomUUID(),
      surface,
      label: isWall(surface) ? 'Backsplash' : 'Inlay',
      aMm: b?.fromLeftMm ?? 0,
      bMm: b?.yMm ?? 0,
      widthMm: b?.widthMm ?? 1000,
      heightMm: b?.heightMm ?? 1000,
    });
  }

  function save() {
    if (!draft?.finishId) return;
    const x = isWall(draft.surface) ? wallXFromLeft(draft.surface, draft.aMm, draft.widthMm, dims) : draft.aMm;
    const patch: SurfacePatch = {
      id: draft.id,
      surface: draft.surface,
      xMm: x,
      yMm: draft.bMm,
      widthMm: draft.widthMm,
      heightMm: draft.heightMm,
      finishId: draft.finishId,
      colorOverride: draft.colorOverride ?? undefined,
      label: draft.label.trim() || undefined,
    };
    const rest = patches.filter((p) => p.id !== patch.id);
    setSurfacePatches([...rest, patch]);
    setDraft(null);
  }

  return (
    <section aria-label="Patches" className="flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-[13px] font-semibold">Patches</span>
        {!draft && (
          <Button size="sm" variant="outline" onClick={startNew}>
            <Plus /> Add patch
          </Button>
        )}
      </div>
      <span className="text-xs text-muted-foreground">
        An area of another finish on a wall, floor or ceiling: a backsplash band, a feature panel, a floor inlay. Charged on the part you can see.
      </span>

      {patches.map((p) => {
        const f = finishes.find((x) => x.id === p.finishId);
        return (
          <div key={p.id} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-[13px]">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setDraft(toDraft(p))}>
              <span className="font-medium">{p.label || 'Patch'}</span>
              <span className="text-muted-foreground">
                {' '}
                · {SURFACE_LABELS[p.surface]} · {p.widthMm} × {p.heightMm} mm · {f?.label ?? 'no finish'} · {patchVisibleSqM(p, layout, cabinets, appliances).toFixed(2)} m² seen
              </span>
            </button>
            <Button variant="ghost" size="icon-xs" aria-label={`Delete ${p.label || 'patch'}`} onClick={() => setSurfacePatches(patches.filter((x) => x.id !== p.id))}>
              <Trash2 />
            </Button>
          </div>
        );
      })}

      {draft && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Surface
              <select
                value={draft.surface}
                onChange={(e) => setDraft({ ...draft, surface: e.target.value as PatchSurface })}
                className="h-9 rounded-lg border border-input bg-card px-2 text-sm text-foreground"
              >
                {surfaces.map((s) => (
                  <option key={s} value={s}>
                    {SURFACE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Name
              <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} className="h-9 rounded-lg border border-input bg-card px-2 text-sm text-foreground" />
            </label>
          </div>
          {isWall(draft.surface) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const b = backsplashPreset(draft.surface as WallOrientation, layout, cabinets);
                setDraft({ ...draft, aMm: b.fromLeftMm, bMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, label: draft.label || 'Backsplash' });
              }}
            >
              Backsplash: counter to wall cabinets
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <NumberBox label={isWall(draft.surface) ? 'From the left (mm)' : 'From the west wall (mm)'} value={draft.aMm} onChange={(aMm) => setDraft({ ...draft, aMm })} />
            <NumberBox label={isWall(draft.surface) ? 'From the floor (mm)' : 'From the north wall (mm)'} value={draft.bMm} onChange={(bMm) => setDraft({ ...draft, bMm })} />
            <NumberBox label="Width (mm)" value={draft.widthMm} onChange={(widthMm) => setDraft({ ...draft, widthMm })} />
            <NumberBox label={isWall(draft.surface) ? 'Height (mm)' : 'Depth (mm)'} value={draft.heightMm} onChange={(heightMm) => setDraft({ ...draft, heightMm })} />
          </div>
          <SurfaceFinishPicker
            title={draft.label || 'Patch'}
            surface={isWall(draft.surface) ? 'wall' : draft.surface}
            finishId={draft.finishId}
            tint={draft.colorOverride}
            onFinishChange={(finishId) => setDraft({ ...draft, finishId })}
            onTintChange={(colorOverride) => setDraft({ ...draft, colorOverride })}
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={!draft.finishId || draft.widthMm <= 0 || draft.heightMm <= 0}>
              Save patch
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
