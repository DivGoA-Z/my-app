// src/lib/pictureCheck/jobs.ts
//
// The browser's side of a picture job (§171, §177): start, record, choose
// the picture shown, finish. Every write is a render_job_* function in
// supabase/schema.sql; the job's counters are the database's.

import { supabase } from '../Supabaseclient';
import type { CheckStatus } from '../renders';
import type { PictureChoice } from './limits';

export async function startJob(args: { id: string; mode: PictureChoice; projectId: string | null; layoutId: string }): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  const { data, error } = await supabase.rpc('render_job_start', { p_id: args.id, p_mode: args.mode, p_project: args.projectId, p_layout: args.layoutId });
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) return { allowed: false, reason: 'Checked pictures aren’t set up yet: re-run supabase/schema.sql.' };
    return { allowed: false, reason: `The picture couldn’t be started: ${error.message}` };
  }
  const d = data as { allowed?: boolean; reason?: string };
  return d.allowed ? { allowed: true } : { allowed: false, reason: d.reason ?? 'The picture couldn’t be started.' };
}

// The job's own record (checklist, decisions, kept, known_problems). A
// failed write is logged, never in the way of the picture.
export async function updateJob(id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc('render_job_update', { p_job: id, p_patch: patch });
  if (error) console.error('render_job_update failed', error.message);
}

export async function chooseRender(jobId: string, renderId: string, status: CheckStatus): Promise<void> {
  const { error } = await supabase.rpc('render_job_choose', { p_job: jobId, p_render: renderId, p_check_status: status });
  if (error) throw new Error(`Couldn’t save which picture was chosen: ${error.message}`);
}

export async function finishJob(id: string, status: 'done' | 'failed'): Promise<void> {
  const { error } = await supabase.rpc('render_job_finish', { p_job: id, p_status: status });
  if (error) console.error('render_job_finish failed', error.message);
}
