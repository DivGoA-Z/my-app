// @vitest-environment jsdom
//
// The Sign-ups page (§166). The database calls are replaced at the lib
// boundary; who may call them is proved in supabase/isolation_check.sql.

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SignupsPage } from '../admin/SignupsPage';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { resetStore } from '../../test/store';
import { matchingBusiness, type WaitingSignup } from '../../lib/signups';

const approveSignup = vi.fn(async () => 'biz_new');
let waiting: WaitingSignup[] = [];
const businesses = [
  { id: 'biz_default', name: 'My Business' },
  { id: 'biz_asha', name: 'Asha Kitchens' },
];

vi.mock('../../lib/signups', async (orig) => ({
  ...(await orig<typeof import('../../lib/signups')>()),
  fetchWaitingSignups: vi.fn(async () => ({ waiting, businesses })),
  approveSignup: (...a: unknown[]) => approveSignup(...(a as [])),
}));

const signup = (extra: Partial<WaitingSignup>): WaitingSignup => ({
  userId: 'u1', email: 'ravi@example.com', name: 'Ravi', businessName: 'Ravi Interiors', signedUpAt: '2026-12-28T10:00:00Z', emailConfirmed: true, ...extra,
});

beforeEach(() => {
  resetStore();
  approveSignup.mockClear();
});

describe('Sign-ups (§166)', () => {
  it('approves as a new business under the name they typed, or one changed here', async () => {
    const user = userEvent.setup();
    waiting = [signup({})];
    render(<SignupsPage />);
    const name = await screen.findByLabelText('New business name');
    expect(name).toHaveValue('Ravi Interiors');
    await user.clear(name);
    await user.type(name, 'Ravi Modular');
    await user.click(screen.getByRole('button', { name: 'Approve as a new business' }));
    expect(approveSignup).toHaveBeenCalledWith('u1', { kind: 'new', name: 'Ravi Modular' });
    expect(await screen.findByText('Nobody is waiting.')).toBeInTheDocument();
  });

  it("a matching business name is only suggested; joining is confirmed first", async () => {
    const user = userEvent.setup();
    waiting = [signup({ businessName: '  asha   kitchens ' })];
    render(
      <>
        <SignupsPage />
        <ConfirmDialog />
      </>
    );
    expect(await screen.findByText(/“Asha Kitchens” already exists/)).toBeInTheDocument();
    // Still a new business by default.
    expect(screen.getByRole('button', { name: 'Approve as a new business' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /Joins an existing business/ }));
    expect(screen.getByLabelText('Business to join')).toHaveValue('biz_asha');
    await user.click(screen.getByRole('button', { name: 'Add to Asha Kitchens' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent("They'll see and change all of Asha Kitchens's customers");
    expect(approveSignup).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Add to Asha Kitchens' }));
    expect(approveSignup).toHaveBeenCalledWith('u1', { kind: 'join', businessId: 'biz_asha' });
  });

  it('says when they have not confirmed their email', async () => {
    waiting = [signup({ emailConfirmed: false })];
    render(<SignupsPage />);
    expect(await screen.findByText(/haven't confirmed their email yet/)).toBeInTheDocument();
  });
});

describe('matchingBusiness', () => {
  it('ignores case and spacing, and a blank name matches nothing', () => {
    expect(matchingBusiness(signup({ businessName: 'MY  business' }), businesses)?.id).toBe('biz_default');
    expect(matchingBusiness(signup({ businessName: '' }), businesses)).toBeUndefined();
    expect(matchingBusiness(signup({ businessName: null }), businesses)).toBeUndefined();
  });
});
