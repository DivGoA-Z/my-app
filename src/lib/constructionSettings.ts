// src/lib/constructionSettings.ts
//
// CRUD for the business's construction settings (`construction_settings`
// table — see supabase/schema.sql and types/construction.ts). Same shape
// as lib/rates.ts: one row per business, no create/delete, a fetch that
// falls back to defaults when no row exists yet, and an upsert on save.

import type { StyleDefaults } from './styleDefaults';
import { DEFAULT_STANDARD_SIZES, normalizeStandardSizes, type StandardSizes } from './standardSizes';
import { normalizeFitRules, type FitRules } from './fitWall';
import { supabase } from './Supabaseclient';
import {
  defaultConstructionSettings,
  sanitizeConstruction,
  type ConstructionSettings,
} from '../types/construction';

interface ConstructionRow {
  id: string;
  // Everything except id/timestamps in ONE jsonb column rather than a
  // column per setting: the set of settings will grow (drawer box
  // sizing, plinths, edge-band thickness) and is never queried in SQL —
  // the same reasoning hardware_rates is one column.
  settings: Omit<ConstructionSettings, 'id' | 'createdAt' | 'updatedAt'>;
  business_id: string;
  created_at: string;
  updated_at: string;
}

// Same RLS-scoped, unfiltered select as fetchRateCard: one row per
// business. A missing row is an expected state (defaults); a failed
// request is not, and throws.
export async function fetchConstructionSettings(): Promise<ConstructionSettings> {
  const { data, error } = await supabase.from('construction_settings').select('*').maybeSingle();
  if (error) throw new Error(`Failed to load construction settings: ${error.message}`);
  if (!data) return defaultConstructionSettings();
  const row = data as ConstructionRow;
  return sanitizeConstruction({
    ...row.settings,
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export async function saveConstructionSettings(
  settings: ConstructionSettings,
  businessId: string
): Promise<void> {
  const c = sanitizeConstruction(settings);
  const row: ConstructionRow = {
    id: c.id,
    // Listed field by field rather than spread-minus-keys, so a field
    // added to ConstructionSettings is a compile error here until it's
    // deliberately persisted — not silently dropped or silently stored.
    settings: {
      topFit: c.topFit,
      bottomFit: c.bottomFit,
      backFit: c.backFit,
      grooveDepthMm: c.grooveDepthMm,
      railWidthMm: c.railWidthMm,
      shelfSetbackMm: c.shelfSetbackMm,
      drawerBox: c.drawerBox,
      frontsFrom: c.frontsFrom,
      tandemBottomWidthDeductionMm: c.tandemBottomWidthDeductionMm,
      tandemBottomDepthDeductionMm: c.tandemBottomDepthDeductionMm,
      tandemBackWidthDeductionMm: c.tandemBackWidthDeductionMm,
      tandemBackHeightReductionMm: c.tandemBackHeightReductionMm,
      woodenSlideClearanceMm: c.woodenSlideClearanceMm,
      woodenBoxHeightReductionMm: c.woodenBoxHeightReductionMm,
      depthIncludesFront: c.depthIncludesFront,
      kerfMm: c.kerfMm,
      sheetTrimMm: c.sheetTrimMm,
      confirmed: c.confirmed,
    },
    business_id: businessId,
    created_at: c.createdAt,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from('construction_settings').upsert(row);
  if (error) throw new Error(`Failed to save construction settings: ${error.message}`);
}

// The business's kitchen style defaults (§117), in their own column of
// the same row: kept out of ConstructionSettings, which is part of every
// quote's pricing context. Null when none are set — and when the column
// doesn't exist yet (schema.sql not re-run), so loading never breaks.
export async function fetchBusinessStyleDefaults(): Promise<StyleDefaults | null> {
  const { data, error } = await supabase.from('construction_settings').select('style_defaults').maybeSingle();
  if (error || !data) return null;
  return (data as { style_defaults: StyleDefaults | null }).style_defaults ?? null;
}

// The business's standard cabinet sizes (§147), same column posture as
// the style defaults: absent or unreadable → the library defaults.
export async function fetchStandardSizes(): Promise<StandardSizes> {
  const { data, error } = await supabase.from('construction_settings').select('standard_sizes').maybeSingle();
  if (error || !data) return DEFAULT_STANDARD_SIZES;
  return normalizeStandardSizes((data as { standard_sizes: unknown }).standard_sizes);
}

export async function saveStandardSizes(sizes: StandardSizes, settingsId: string, businessId: string): Promise<void> {
  const { error } = await supabase
    .from('construction_settings')
    .upsert({ id: settingsId, business_id: businessId, standard_sizes: sizes });
  if (error) {
    throw new Error(
      /standard_sizes/.test(error.message)
        ? 'Saving standard sizes needs a database update: re-run supabase/schema.sql in the Supabase SQL editor.'
        : `Failed to save standard sizes: ${error.message}`
    );
  }
}

// Writes only that column (plus the row's keys, for a first save): an
// upsert updates just the columns it's given, so `settings` is untouched.
export async function saveBusinessStyleDefaults(
  defaults: StyleDefaults | null,
  settingsId: string,
  businessId: string
): Promise<void> {
  const { error } = await supabase
    .from('construction_settings')
    .upsert({ id: settingsId, business_id: businessId, style_defaults: defaults });
  if (error) {
    throw new Error(
      /style_defaults/.test(error.message)
        ? 'Saving defaults needs a database update: re-run supabase/schema.sql in the Supabase SQL editor.'
        : `Failed to save defaults: ${error.message}`
    );
  }
}

// How a wall is made up from the catalogue (§163): filler and custom-width
// limits. Null = not set yet (the defaults apply, and Getting started
// still asks), as with the style defaults; also null when the column
// doesn't exist yet, so loading never breaks.
export async function fetchFitRules(): Promise<FitRules | null> {
  const { data, error } = await supabase.from('construction_settings').select('fit_rules').maybeSingle();
  if (error || !data) return null;
  const raw = (data as { fit_rules: unknown }).fit_rules;
  return raw ? normalizeFitRules(raw) : null;
}

export async function saveFitRules(rules: FitRules, settingsId: string, businessId: string): Promise<void> {
  const { error } = await supabase.from('construction_settings').upsert({ id: settingsId, business_id: businessId, fit_rules: rules });
  if (error) {
    throw new Error(
      /fit_rules/.test(error.message)
        ? 'Saving needs a database update: re-run supabase/schema.sql in the Supabase SQL editor.'
        : `Failed to save: ${error.message}`
    );
  }
}

// §168: the rate keys confirmed as real prices (see sampleRates in
// types/rates.ts). Empty when none, or when the column isn't there yet.
export async function fetchCheckedRates(): Promise<string[]> {
  const { data, error } = await supabase.from('construction_settings').select('checked_rates').maybeSingle();
  if (error || !data) return [];
  const raw = (data as { checked_rates: unknown }).checked_rates;
  return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : [];
}

export async function saveCheckedRates(keys: string[], settingsId: string, businessId: string): Promise<void> {
  const { error } = await supabase.from('construction_settings').upsert({ id: settingsId, business_id: businessId, checked_rates: keys });
  if (error) {
    throw new Error(
      /checked_rates/.test(error.message)
        ? 'Saving needs a database update: re-run supabase/schema.sql in the Supabase SQL editor.'
        : `Failed to save: ${error.message}`
    );
  }
}

