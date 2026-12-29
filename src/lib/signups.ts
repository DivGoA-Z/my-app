// src/lib/signups.ts
//
// The software owner's Sign-ups page (§166): who is waiting for access,
// and approving them, as a new business or into one that exists. Both
// calls go through database functions that check is_super_admin()
// themselves; the page being hidden from others is convenience, not the
// guard (as with usageAdmin.ts).

import { supabase } from './Supabaseclient';

export interface WaitingSignup {
  userId: string;
  email: string;
  name: string | null;
  // What they typed as "Business name" when signing up; may be blank.
  businessName: string | null;
  signedUpAt: string;
  // Unconfirmed: they haven't clicked the link in Supabase's email yet,
  // so they can't sign in even once approved.
  emailConfirmed: boolean;
}

export interface BusinessChoice {
  id: string;
  name: string;
}

export type Approval = { kind: 'new'; name: string } | { kind: 'join'; businessId: string };

const friendly = (message: string, what: string) =>
  message.includes('Not allowed') ? 'Only the software owner can do this.' : `Couldn’t ${what}: ${message}`;

export async function fetchWaitingSignups(): Promise<{ waiting: WaitingSignup[]; businesses: BusinessChoice[] }> {
  const { data, error } = await supabase.rpc('admin_waiting_signups');
  if (error) throw new Error(friendly(error.message, 'load sign-ups'));
  const d = data as { waiting: WaitingSignup[]; businesses: BusinessChoice[] };
  return { waiting: d.waiting ?? [], businesses: d.businesses ?? [] };
}

// Returns the business id they're now in.
export async function approveSignup(userId: string, approval: Approval): Promise<string> {
  const { data, error } = await supabase.rpc('admin_approve_signup', {
    p_user: userId,
    p_business: approval.kind === 'join' ? approval.businessId : null,
    p_name: approval.kind === 'new' ? approval.name.trim() || null : null,
  });
  if (error) throw new Error(friendly(error.message, 'approve'));
  return data as string;
}

// A business whose name matches what they typed, ignoring case and spaces:
// most likely a colleague of someone already approved. Only a SUGGESTION:
// a stranger can type any name, and joining shows them that business's
// customers and quotes, so the page never picks it by default.
export function matchingBusiness(signup: WaitingSignup, businesses: BusinessChoice[]): BusinessChoice | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const typed = norm(signup.businessName ?? '');
  return typed ? businesses.find((b) => norm(b.name) === typed) : undefined;
}
