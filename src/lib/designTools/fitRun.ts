// src/lib/designTools/fitRun.ts
//
// The design agent's fit_run tool (§163): fill an exact stretch of wall
// with the agent's CHOICE of units, the widths worked out by fitWall
// (catalogue widths exactly; else a filler up to the business's limit;
// else one unit made to a custom width within the business's limits). The agent says
// what kind of storage goes there ("these drawer units"), never sizes.
//
// Typical use: place the sink unit and the hob's unit with fill_run,
// then fit_run each gap between them and the corners.
//
// Places through fill_run, so the same checks apply (end of wall,
// clashes, windows). A filler is left as a gap at the END of the run and
// returned as a loose part for the cutting list and the quote (§48),
// which the caller adds to the layout's looseParts.

import type { ExtraPart, PlacedCabinetItem } from '../../types/cabinet';
import type { WallOrientation } from '../../types/layout';
import { DEFAULT_FIT_RULES, fitWall, type FitRules } from '../fitWall';
import { fillRun, type DesignContext, type FillRunResult } from './fillRun';

export interface FitRunInput {
  wall: WallOrientation;
  fromLeftMm: number;
  lengthMm: number;
  // Catalogue ids the run may use, all of one level (base, wall or tall),
  // e.g. every drawer unit. Where two share a width, the first listed wins.
  choices: string[];
  bottomMm?: number;
}

export interface FitRunResult {
  placed: PlacedCabinetItem[];
  filler?: { fromLeftMm: number; widthMm: number; part: ExtraPart };
  // The widened unit, said plainly for the agent to pass on.
  custom?: { cabinetId: string; catalogueWidthMm: number; widthMm: number };
  problem?: string;
}

export function fitRun(
  ctx: DesignContext,
  input: FitRunInput,
  rules: FitRules = DEFAULT_FIT_RULES,
  newId: () => string = () => crypto.randomUUID()
): FitRunResult {
  const options = input.choices.map((id) => ctx.catalog.find((c) => c.id === id));
  const missing = input.choices.find((_, i) => !options[i]);
  if (missing) return { placed: [], problem: `No catalogue item with id "${missing}". Use list_catalogue for valid ids.` };
  const items = options as NonNullable<(typeof options)[number]>[];
  const levels = new Set(items.map((c) => (c.moduleType === 'wall-cabinet' ? 'wall' : c.heightMm >= 1800 ? 'tall' : 'base')));
  if (levels.size > 1) return { placed: [], problem: 'Choose units of one level only (base, wall or tall) for a run.' };

  const fit = fitWall(input.lengthMm, items.map((c) => c.widthMm), rules);
  if ('problem' in fit) return { placed: [], problem: fit.problem };

  const byWidth = (w: number) => items.find((c) => c.widthMm === w)!;
  const modules = fit.widthsMm.map((w, i) =>
    fit.widened?.index === i ? { id: byWidth(fit.widened.fromMm).id, widthMm: w } : byWidth(w).id
  );
  const run: FillRunResult = fillRun(ctx, { wall: input.wall, fromLeftMm: input.fromLeftMm, modules, bottomMm: input.bottomMm }, newId);
  if (run.stoppedAt) return { placed: [], problem: `Fitted ${fit.widthsMm.join(' + ')} mm, but: ${run.stoppedAt.reason}` };

  const result: FitRunResult = { placed: run.placed };
  if (fit.widened) {
    result.custom = { cabinetId: run.placed[fit.widened.index].id, catalogueWidthMm: fit.widened.fromMm, widthMm: fit.widthsMm[fit.widened.index] };
  }
  if (fit.fillerMm > 0) {
    const height = items[0].heightMm;
    result.filler = {
      fromLeftMm: run.endFromLeftMm,
      widthMm: fit.fillerMm,
      part: {
        id: newId(),
        name: `Filler ${fit.fillerMm} mm, ${input.wall} wall, ${run.endFromLeftMm} mm from the left`,
        lengthMm: height,
        widthMm: fit.fillerMm,
        quantity: 1,
        // The face shows; its long edges meet the units either side.
        edgeLong: 0,
        edgeShort: 1,
      },
    };
  }
  return result;
}
