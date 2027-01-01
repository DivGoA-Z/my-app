// agent/session.ts
//
// The design agent's working state (§164): signed in as a real designer
// login, the business's catalogue and rules loaded once, and ONE draft
// design held in memory while the agent builds it. Nothing reaches the
// database until save_design, and that always creates a NEW customer:
// the app opens a customer's newest design, so saving under an existing
// customer would replace what the designer sees there.
//
// Imported only after agent/server.ts has loaded .env (the Supabase
// client reads it at import).

import { supabase } from '../src/lib/Supabaseclient';
import { fetchApplianceCatalog, fetchCabinetCatalog } from '../src/lib/Inventory';
import { fetchFinishes } from '../src/lib/finishes';
import { fetchHandles } from '../src/lib/handles';
import { fetchFixtureCatalog } from '../src/lib/fixtureCatalog';
import { fetchRateCard } from '../src/lib/rates';
import { fetchBusinessStyleDefaults, fetchConstructionSettings, fetchFitRules, fetchStandardSizes } from '../src/lib/constructionSettings';
import { createCustomer } from '../src/lib/customers';
import { saveProjectBundle } from '../src/lib/Persistence';
import { DEFAULT_FIT_RULES, type FitRules } from '../src/lib/fitWall';
import { withStyleDefaults, type StyleDefaults } from '../src/lib/styleDefaults';
import type { StandardSizes } from '../src/lib/standardSizes';
import type { PricingContext } from '../src/lib/bom';
import type { DesignContext } from '../src/lib/designTools/fillRun';
import type { ApplianceCatalogItem, CatalogItem } from '../src/types/Catalog';
import type { ExtraPart, PlacedCabinetItem } from '../src/types/cabinet';
import type { PlacedApplianceItem } from '../src/types/appliance';
import type { RoomDimensions, RoomLayout, Wall } from '../src/types/layout';
import type { SurfaceFinish } from '../src/types/finish';
import type { HandleSpec } from '../src/types/front';
import type { FixtureCatalogItem } from '../src/types/fixture';
import type { RateCard } from '../src/types/rates';
import type { ConstructionSettings } from '../src/types/construction';

interface Business {
  id: string;
  catalog: CatalogItem[];
  applianceCatalog: ApplianceCatalogItem[];
  finishes: SurfaceFinish[];
  handles: HandleSpec[];
  fixtureCatalog: FixtureCatalogItem[];
  rates: RateCard;
  construction: ConstructionSettings;
  style: StyleDefaults | null;
  standard: StandardSizes;
  fitRules: FitRules;
}

export interface Draft {
  layout: RoomLayout;
  cabinets: PlacedCabinetItem[];
  appliances: PlacedApplianceItem[];
}

let business: Business | null = null;
let draft: Draft | null = null;

// Signs in with AGENT_EMAIL / AGENT_PASSWORD from .env: a normal
// designer login, so row-level security limits the agent to that
// login's business exactly as it limits the app. The service-role key
// (which bypasses it) is deliberately not used.
export async function connect(): Promise<Business> {
  if (business) return business;
  const email = process.env.AGENT_EMAIL;
  const password = process.env.AGENT_PASSWORD;
  if (!email || !password) {
    throw new Error('Add AGENT_EMAIL and AGENT_PASSWORD (a designer login for your business) to .env, then restart the agent server.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`Couldn't sign in as ${email}: ${error?.message ?? 'no user'}`);
  const { data: member, error: memberError } = await supabase.from('business_users').select('business_id').eq('user_id', data.user.id).limit(1).maybeSingle();
  if (memberError) throw new Error(`Couldn't read the login's business: ${memberError.message}`);
  if (!member?.business_id) throw new Error(`${email} isn't linked to a business yet.`);
  // §170: the software owner switches the design agent on per business
  // (Clients page). Fails CLOSED like the Worker's usage check: if the
  // switch can't be read (schema.sql not re-run), the agent doesn't run.
  const { data: services, error: servicesError } = await supabase.rpc('my_ai_services');
  if (servicesError) throw new Error(`Couldn't check whether the design agent is on for this business: ${servicesError.message}. Re-run supabase/schema.sql if it's missing.`);
  if ((services as { design_agent?: boolean } | null)?.design_agent !== true) {
    throw new Error('The design agent isn’t turned on for this business. The software owner can turn it on: Clients → Design agent.');
  }

  const [catalog, applianceCatalog, finishes, handles, fixtureCatalog, rates, construction, style, standard, fitRules] = await Promise.all([
    fetchCabinetCatalog(),
    fetchApplianceCatalog(),
    fetchFinishes(),
    fetchHandles(),
    fetchFixtureCatalog(),
    fetchRateCard(),
    fetchConstructionSettings(),
    fetchBusinessStyleDefaults(),
    fetchStandardSizes(),
    fetchFitRules(),
  ]);
  business = {
    id: member.business_id as string,
    catalog,
    applianceCatalog,
    finishes,
    handles,
    fixtureCatalog,
    rates,
    construction,
    style,
    standard,
    fitRules: fitRules ?? DEFAULT_FIT_RULES,
  };
  return business;
}

export function startDraft(room: { dimensions: RoomDimensions; walls: Wall[] }, name: string): Draft {
  const now = new Date().toISOString();
  draft = {
    layout: {
      id: crypto.randomUUID(),
      projectId: '',
      name,
      dimensions: room.dimensions,
      walls: room.walls,
      obstacles: [],
      cameras: [],
      fixtures: [],
      looseParts: [],
      gridSnapMm: 50,
      createdAt: now,
      updatedAt: now,
    } as RoomLayout,
    cabinets: [],
    appliances: [],
  };
  return draft;
}

export function currentDraft(): Draft {
  if (!draft) throw new Error('No design yet: call create_room first.');
  return draft;
}

export function designContext(b: Business, d: Draft): DesignContext {
  return { layout: d.layout, cabinets: d.cabinets, appliances: d.appliances, obstacles: d.layout.obstacles, catalog: b.catalog, applianceCatalog: b.applianceCatalog };
}

export function pricingContext(b: Business, d: Draft): PricingContext {
  return { finishes: b.finishes, handles: b.handles, fixtureCatalog: b.fixtureCatalog, rates: b.rates, construction: b.construction, layout: d.layout };
}

// New cabinets take the business's style (finish, handle, board), as
// the editor's placement does.
export function addCabinets(b: Business, d: Draft, placed: PlacedCabinetItem[]): void {
  d.cabinets.push(...placed.map((c) => (b.style ? withStyleDefaults(c, b.style) : c)));
}

export function addLooseParts(d: Draft, parts: ExtraPart[]): void {
  d.layout.looseParts = [...(d.layout.looseParts ?? []), ...parts];
}

export function removeItems(d: Draft, ids: string[]): string[] {
  const gone = new Set(ids);
  const removed = [...d.cabinets, ...d.appliances].filter((x) => gone.has(x.id)).map((x) => x.id);
  d.cabinets = d.cabinets.filter((c) => !gone.has(c.id));
  d.appliances = d.appliances.filter((a) => !gone.has(a.id));
  d.layout.looseParts = (d.layout.looseParts ?? []).filter((p) => !gone.has(p.id));
  return removed;
}

// A new customer, "AI draft · <name>", holding this design; the brief in
// its notes. Returns the customer's id for the designer to open.
export async function saveDraft(b: Business, d: Draft, name: string, brief: string): Promise<{ customerId: string; customerName: string }> {
  const project = await createCustomer(
    { clientName: `AI draft · ${name}`, phone: '', address: '', locality: '', notes: `Made by the design assistant.\n\nBrief: ${brief}`, madeByAi: true },
    b.id
  );
  await saveProjectBundle({ project, layout: { ...d.layout, projectId: project.id, name }, cabinets: d.cabinets, appliances: d.appliances }, b.id);
  return { customerId: project.id, customerName: project.clientName };
}
