// Whether the setup screen is due (§167), read at sign-in. It must never
// trap a business on it because the database is behind (schema.sql not
// re-run) or the read failed, and never shows for the demo.

import { describe, expect, it, vi } from 'vitest';

type Reply = { data: unknown; error: { message: string } | null };
let replies: Record<string, Reply> = {};
vi.mock('./Supabaseclient', () => ({
  supabase: {
    from: () => ({
      select: (cols: string) => ({ eq: () => ({ maybeSingle: async () => replies[cols] }) }),
    }),
  },
}));

const { fetchBusinessFlags } = await import('./businessProfile');

describe('fetchBusinessFlags (§167)', () => {
  it('due when setup_finished_at is null; not once it is set', async () => {
    replies = { 'is_demo, setup_finished_at': { data: { is_demo: false, setup_finished_at: null }, error: null } };
    expect(await fetchBusinessFlags('b')).toEqual({ isDemo: false, needsSetup: true });
    replies = { 'is_demo, setup_finished_at': { data: { is_demo: false, setup_finished_at: '2026-12-29T00:00:00Z' }, error: null } };
    expect(await fetchBusinessFlags('b')).toEqual({ isDemo: false, needsSetup: false });
  });

  it('never for the demo', async () => {
    replies = { 'is_demo, setup_finished_at': { data: { is_demo: true, setup_finished_at: null }, error: null } };
    expect(await fetchBusinessFlags('b')).toEqual({ isDemo: true, needsSetup: false });
  });

  it('a database without the column (schema.sql not re-run) means not due', async () => {
    replies = {
      'is_demo, setup_finished_at': { data: null, error: { message: 'column businesses.setup_finished_at does not exist' } },
      is_demo: { data: { is_demo: false }, error: null },
    };
    expect(await fetchBusinessFlags('b')).toEqual({ isDemo: false, needsSetup: false });
  });
});
