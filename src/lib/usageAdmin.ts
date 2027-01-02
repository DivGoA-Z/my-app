// src/lib/usageAdmin.ts
//
// The super admin's Usage page (§132): AI limits (images and tokens, per
// day / week / month) for every business, and what each has used. Every
// call goes through a database function that checks is_super_admin()
// itself; the page being hidden from others is convenience, not the guard.

import { supabase } from './Supabaseclient';
import { TYPICAL_TOKENS } from './pictureCheck/limits';

export const LIMIT_KEYS = ['images_per_day', 'images_per_week', 'images_per_month', 'tokens_per_day', 'tokens_per_week', 'tokens_per_month'] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
// null = no limit (defaults) / use the default (a business).
export type Limits = Record<LimitKey, number | null>;

export interface UsedNumbers {
  images_day: number;
  images_week: number;
  images_month: number;
  tokens_day: number;
  tokens_week: number;
  tokens_month: number;
}

export interface BusinessUsage {
  id: string;
  name: string;
  // The business's own numbers; null when it only uses the defaults.
  own: Limits | null;
  // What applies (own, else default) and what's been used.
  limits: Limits;
  used: UsedNumbers;
  // §170, the Clients page. Missing from a database where schema.sql
  // hasn't been re-run: then every switch reads off and can't be saved.
  services: AiServices;
  createdAt: string | null;
  isDemo: boolean;
  setupFinished: boolean;
  members: number;
  // §171: what one checked or quick picture typically uses here, so a
  // token limit can be read in pictures. The starting figures until the
  // database sends its own.
  typicalTokens: { checked: number; quick: number };
}

// §170: the AI services a business (client) may use, each switched by the
// software owner. The database enforces them (usage_check for Help and
// pictures; the design agent checks my_ai_services when it signs in;
// render_job_start and render_job_claim for self-checking pictures).
// `under: true` = shown in the column under the one before it in a
// three-column grid: Self-checking pictures sits under AI pictures, which
// it needs (§171).
export const AI_SERVICES = [
  { key: 'help', label: 'Help assistant', hint: 'The ? button: answers questions about the app', under: false },
  { key: 'images', label: 'AI pictures', hint: 'Make image in 3D: photo-realistic pictures of a design', under: false },
  { key: 'design_agent', label: 'Design agent', hint: 'Designs a whole kitchen from a brief (in development)', under: false },
  { key: 'self_check', label: 'Self-checking pictures', hint: 'Checks each picture against the design and improves it. Needs AI pictures on.', under: true },
] as const;
export type AiServiceKey = (typeof AI_SERVICES)[number]['key'];
export type AiServices = Record<AiServiceKey, boolean>;

export const pickServices = (o: Partial<AiServices> | null | undefined): AiServices => ({
  help: o?.help === true,
  images: o?.images === true,
  design_agent: o?.design_agent === true,
  self_check: o?.self_check === true,
});

export interface UsageOverview {
  defaults: Limits;
  businesses: BusinessUsage[];
}

const pickLimits = (o: Partial<Record<LimitKey, number | null>> | null | undefined): Limits =>
  Object.fromEntries(LIMIT_KEYS.map((k) => [k, o?.[k] ?? null])) as Limits;

export async function fetchUsageOverview(): Promise<UsageOverview> {
  const { data, error } = await supabase.rpc('admin_usage_overview');
  if (error) throw new Error(error.message.includes('Not allowed') ? 'Only the software owner can see this page.' : `Couldn’t load usage: ${error.message}`);
  const d = data as {
    defaults: Partial<Limits>;
    businesses: {
      id: string;
      name: string;
      own: Partial<Limits> | null;
      status: { limits: Partial<Limits>; used: UsedNumbers };
      services?: Partial<AiServices>;
      createdAt?: string;
      isDemo?: boolean;
      setupFinished?: boolean;
      members?: number;
      typicalTokens?: { checked?: number; quick?: number };
    }[];
  };
  return {
    defaults: pickLimits(d.defaults),
    businesses: d.businesses.map((b) => ({
      id: b.id,
      name: b.name,
      own: b.own ? pickLimits(b.own) : null,
      limits: pickLimits(b.status.limits),
      used: b.status.used,
      services: pickServices(b.services),
      createdAt: b.createdAt ?? null,
      isDemo: b.isDemo === true,
      setupFinished: b.setupFinished !== false,
      members: b.members ?? 0,
      typicalTokens: {
        checked: b.typicalTokens?.checked || TYPICAL_TOKENS.checked,
        quick: b.typicalTokens?.quick || TYPICAL_TOKENS.quick,
      },
    })),
  };
}

// Your own business's limits and usage (§134), for everyone's Usage page.
// `now` is the database's clock, so the projection and the limits agree
// on which day it is even if this device's clock is off.
export interface MyUsage {
  limits: Limits;
  used: UsedNumbers;
  now: Date;
  // §177: what a checked and a quick picture typically use here.
  typicalTokens: { checked: number; quick: number };
}

export async function fetchMyUsage(): Promise<MyUsage> {
  const { data, error } = await supabase.rpc('my_usage_status');
  if (error) {
    // PostgREST's "function not found" (PGRST202) or Postgres's 42883.
    if (error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist/i.test(error.message)) {
      throw new Error('Usage isn’t set up yet: re-run supabase/schema.sql.');
    }
    throw new Error(`Couldn’t load your usage: ${error.message}`);
  }
  const d = data as { limits: Partial<Limits>; used: UsedNumbers; now?: string; typicalTokens?: { checked?: number; quick?: number } };
  return {
    limits: pickLimits(d.limits),
    used: d.used,
    now: d.now ? new Date(d.now) : new Date(),
    typicalTokens: { checked: d.typicalTokens?.checked || TYPICAL_TOKENS.checked, quick: d.typicalTokens?.quick || TYPICAL_TOKENS.quick },
  };
}

export async function saveDefaultLimits(limits: Limits): Promise<void> {
  const { error } = await supabase.rpc('admin_set_default_usage_limits', { p_limits: limits });
  if (error) throw new Error(`Couldn’t save the defaults: ${error.message}`);
}

export async function saveBusinessLimits(businessId: string, limits: Limits): Promise<void> {
  const { error } = await supabase.rpc('admin_set_business_usage_limits', { p_business: businessId, p_limits: limits });
  if (error) throw new Error(`Couldn’t save the limits: ${error.message}`);
}

// Switches one or more of a client's services; returns them all as saved.
export async function saveAiServices(businessId: string, patch: Partial<AiServices>): Promise<AiServices> {
  const { data, error } = await supabase.rpc('admin_set_ai_services', { p_business: businessId, p_services: patch });
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Not set up yet: re-run supabase/schema.sql.');
    }
    throw new Error(`Couldn’t save: ${error.message}`);
  }
  return pickServices(data as Partial<AiServices>);
}

// The signed-in person's own business's services (its Usage page). Null
// when they can't be read (schema.sql not re-run).
export async function fetchMyAiServices(): Promise<AiServices | null> {
  const { data, error } = await supabase.rpc('my_ai_services');
  if (error) return null;
  return pickServices(data as Partial<AiServices>);
}

// "12,500" → 12500; "" → null; anything else → undefined (invalid).
export function parseLimit(text: string): number | null | undefined {
  const t = text.replace(/[,\s]/g, '');
  if (!t) return null;
  if (!/^\d+$/.test(t)) return undefined;
  return Number(t);
}

// 1234567 → "1.2M", 52300 → "52.3k", 999 → "999".
export function shortCount(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${+(n / 1_000).toFixed(1)}k`;
  return String(n);
}

// One business's AI images, newest first (§136), for the super admin to
// review on the Usage page. The files are public; the LIST is the guarded
// part (admin_business_renders checks is_super_admin()).
export interface AdminRender {
  id: string;
  createdAt: string;
  cameraLabel: string | null;
  styling: string | null;
  model: string | null;
  imageUrl: string;
  clientName: string | null;
  designName: string | null;
  // §178: a self-checking job's picture: which one, and whether it was shown.
  attempt: string | null;
  isFinal: boolean;
  jobId: string | null;
}

export async function fetchBusinessRenders(businessId: string): Promise<AdminRender[]> {
  const { data, error } = await supabase.rpc('admin_business_renders', { p_business: businessId });
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Not set up yet: re-run supabase/schema.sql.');
    }
    throw new Error(`Couldn’t load the images: ${error.message}`);
  }
  return (
    data as {
      id: string;
      created_at: string;
      camera_label: string | null;
      styling: string | null;
      model: string | null;
      image_url: string;
      client_name: string | null;
      design_name: string | null;
      attempt?: string | null;
      is_final?: boolean | null;
      job_id?: string | null;
    }[]
  ).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    cameraLabel: r.camera_label,
    styling: r.styling,
    model: r.model,
    imageUrl: r.image_url,
    clientName: r.client_name,
    designName: r.design_name,
    attempt: r.attempt ?? null,
    isFinal: r.is_final ?? true,
    jobId: r.job_id ?? null,
  }));
}
