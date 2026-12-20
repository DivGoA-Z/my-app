// The "made by AI" marker (§165): set when the design agent creates the
// customer, read back on load, and never written by the project save,
// so renaming the customer or saving the design can't clear it.

import { describe, expect, it, vi } from 'vitest';

const inserted: Record<string, unknown>[] = [];
vi.mock('./Supabaseclient', () => ({
  supabase: { from: () => ({ insert: async (row: Record<string, unknown>) => (inserted.push(row), { error: null }) }) },
}));

const { createCustomer } = await import('./customers');
const { projectToRow, rowToProject } = await import('./Persistence');

const lead = { clientName: 'AI draft · L-shape', phone: '', address: '', locality: '' };

describe('made by AI (§165)', () => {
  it('the agent sends the marker; the app sends no such column at all', async () => {
    inserted.length = 0;
    const ai = await createCustomer({ ...lead, madeByAi: true }, 'biz');
    const human = await createCustomer(lead, 'biz');
    expect(inserted[0].made_by_ai).toBe(true);
    // Absent, not false: adding a customer works before schema.sql is re-run.
    expect('made_by_ai' in inserted[1]).toBe(false);
    expect(ai.madeByAi).toBe(true);
    expect(human.madeByAi).toBeUndefined();
  });

  it('the project save never writes it, and loading reads it', async () => {
    const ai = await createCustomer({ ...lead, madeByAi: true }, 'biz');
    const row = projectToRow({ ...ai, clientName: 'Mrs Sharma' }, 'biz');
    expect('made_by_ai' in row).toBe(false);
    expect(rowToProject({ ...row, made_by_ai: true }).madeByAi).toBe(true);
    expect(rowToProject({ ...row, made_by_ai: false }).madeByAi).toBeUndefined();
  });
});
