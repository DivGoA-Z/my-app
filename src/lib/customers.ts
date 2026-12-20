// src/lib/customers.ts
//
// Dashboard-level operations on the `projects` table — listing,
// creating a lead, and updating pipeline status. Separate from
// persistence.ts's saveProjectBundle/loadProjectBundle, which handle
// the full project+layout+cabinets bundle for the canvas editor; these
// three only ever touch the `projects` row, reusing its row<->type
// mappers so there's one source of truth for that mapping.

import { supabase } from './Supabaseclient';
import { projectToRow, rowToProject, type ProjectRow } from './Persistence';
import type { CustomerProject, LeadStatus, LostReason } from '../types/customer';

export async function fetchCustomers(): Promise<CustomerProject[]> {
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to fetch customers: ${error.message}`);
  }

  return (data as ProjectRow[]).map(rowToProject);
}

export interface NewLeadInput {
  clientName: string;
  phone: string;
  email?: string;
  address: string;
  locality: string;
  assignedTo?: string;
  notes?: string;
  // §165: only the design agent sets it. Sent only when true, so adding a
  // customer in the app still works before schema.sql adds the column.
  madeByAi?: boolean;
}

// Every new customer starts life as a 'Lead' — that's the entry point
// of the pipeline (Lead -> Layout Drafted -> Quote Sent -> Approved ->
// In Production -> Installed, or Lost), not something the caller chooses.
//
// `businessId` required, no default — see projectToRow's own comment.
export async function createCustomer(
  input: NewLeadInput,
  businessId: string
): Promise<CustomerProject> {
  const now = new Date().toISOString();
  const newProject: CustomerProject = {
    id: crypto.randomUUID(),
    clientName: input.clientName,
    phone: input.phone,
    email: input.email,
    address: input.address,
    locality: input.locality,
    status: 'Lead',
    statusChangedAt: now,
    assignedTo: input.assignedTo,
    notes: input.notes,
    madeByAi: input.madeByAi ? true : undefined,
    createdAt: now,
    updatedAt: now,
  };

  const row = { ...projectToRow(newProject, businessId), ...(input.madeByAi ? { made_by_ai: true } : {}) };
  const { error } = await supabase.from('projects').insert(row);
  if (error) {
    throw new Error(`Failed to create customer: ${error.message}`);
  }

  return newProject;
}

// A stage change. Moving to Lost REQUIRES a reason — it's in the type, so
// a screen can't forget to ask (§69, your rule). Leaving Lost clears the
// reason, so a won-back customer doesn't carry a stale "price".
export type StatusChange =
  | { status: Exclude<LeadStatus, 'Lost'> }
  | { status: 'Lost'; reason: LostReason; note?: string };

export function statusChangeRow(change: StatusChange, now: string) {
  return {
    status: change.status,
    status_changed_at: now,
    updated_at: now,
    lost_reason: change.status === 'Lost' ? change.reason : null,
    lost_note: change.status === 'Lost' ? (change.note?.trim() || null) : null,
  };
}

// Returns the time it recorded, so the caller can update its own copy.
export async function updateCustomerStatus(id: string, change: StatusChange): Promise<string> {
  const now = new Date().toISOString();
  const { error } = await supabase.from('projects').update(statusChangeRow(change, now)).eq('id', id);

  if (error) {
    throw new Error(`Failed to update status for ${id}: ${error.message}`);
  }
  return now;
}

// The install date of a job in production (§69) — drives "Installs
// coming up" on Home. null clears it.
export async function setInstallDate(id: string, installDate: string | null): Promise<void> {
  const { error } = await supabase
    .from('projects')
    .update({ install_date: installDate, updated_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    throw new Error(`Failed to set install date for ${id}: ${error.message}`);
  }
}

// Free-text notes about a customer (§96): budget, timing, who decides,
// site access — anything. Blank clears them. A refused update (RLS)
// comes back as zero rows rather than an error, so that's checked.
export async function updateCustomerNotes(id: string, notes: string): Promise<void> {
  const { data, error } = await supabase
    .from('projects')
    .update({ notes: notes.trim() || null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id');
  if (error) throw new Error(`Failed to save notes: ${error.message}`);
  if (!data || data.length === 0) throw new Error('Notes not saved: this customer may belong to another business.');
}

// A customer's details, corrected after they were added (§130): name,
// phone, address, locality. Only these columns are written, so the stage,
// notes and quote total are untouched. A refused update (RLS) comes back
// as zero rows, so that's checked.
export interface CustomerDetails {
  clientName: string;
  phone: string;
  address: string;
  locality: string;
}

export async function updateCustomerDetails(id: string, d: CustomerDetails): Promise<void> {
  const { data, error } = await supabase
    .from('projects')
    .update({
      client_name: d.clientName.trim(),
      phone: d.phone.trim(),
      address: d.address.trim(),
      locality: d.locality.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id');
  if (error) throw new Error(`Failed to save the details: ${error.message}`);
  if (!data || data.length === 0) throw new Error('Not saved: this customer may belong to another business.');
}

// §156: delete a customer who has NO frozen quote (a test lead, a
// duplicate). Their designs go with them (layouts cascade), and their AI
// images (rows and files) are removed first, since nothing else points at
// them. A customer with a quote is refused here AND by the database
// (refuse_delete_quoted_customer), which also covers a stale screen.
export async function deleteCustomer(id: string): Promise<void> {
  const { data: quotes, error: quoteError } = await supabase.from('quotes').select('id').eq('project_id', id).limit(1);
  if (quoteError) throw new Error(`Couldn't check for quotes: ${quoteError.message}`);
  if (quotes && quotes.length > 0) throw new Error('This customer has a frozen quote, so they can’t be deleted. Mark them as lost instead.');

  const { data: renders } = await supabase.from('design_renders').select('id, image_path').eq('project_id', id);
  const paths = (renders ?? []).map((r: { image_path: string }) => r.image_path).filter(Boolean);
  if (paths.length) await supabase.storage.from('renders').remove(paths);
  if (renders?.length) await supabase.from('design_renders').delete().eq('project_id', id);

  const { data, error } = await supabase.from('projects').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message.includes('frozen quote') ? 'This customer has a frozen quote, so they can’t be deleted. Mark them as lost instead.' : `Couldn't delete: ${error.message}`);
  if (!data || data.length === 0) throw new Error('Not deleted: this customer may belong to another business.');
}
