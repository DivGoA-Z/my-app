// @vitest-environment jsdom
//
// The setup screen (§167). Store actions are spies (resetStore); the
// auth store's finishSetup is replaced here, so nothing reaches Supabase.

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SetupScreen } from '../setup/SetupScreen';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { resetStore } from '../../test/store';
import { useAuthStore } from '../../store/authStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useUnsavedEdits } from '../../store/unsavedEdits';

const finishSetup = vi.fn(async () => {});

function setup() {
  const onLater = vi.fn();
  const onDone = vi.fn();
  render(
    <>
      <SetupScreen onLater={onLater} onDone={onDone} onOpenCatalogue={() => {}} />
      <ConfirmDialog />
    </>
  );
  return { onLater, onDone, user: userEvent.setup() };
}

beforeEach(() => {
  localStorage.clear();
  useUnsavedEdits.getState().clear();
  resetStore();
  finishSetup.mockClear();
  useAuthStore.setState({ businessId: 'biz_new', businessName: 'Asha Kitchens', businessProfile: { name: 'Asha Kitchens', phone: '', logoUrl: null, gstin: '', showGstin: false }, finishSetup });
});

describe('Setup screen (§167)', () => {
  it('walks the five steps; nothing is required; Finish records it and leaves', async () => {
    const { user, onDone } = setup();
    expect(screen.getByRole('heading', { name: 'Your business' })).toBeInTheDocument();
    expect(screen.getByText(/step 1 of 5/)).toHaveTextContent('Setting up Asha Kitchens');
    for (const next of ['Your main rates', 'Your catalogue', 'Fitting a wall', 'Done']) {
      await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('heading', { name: next, level: 1 })).toBeInTheDocument();
    }
    // Nothing was saved, so nothing is ticked.
    expect(screen.getByText('Main rates').parentElement).toHaveTextContent('not yet');
    await user.click(screen.getByRole('button', { name: 'Finish and start designing' }));
    expect(finishSetup).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  it('main rates: a sheet price is saved as ₹/m², and the rest of the card is untouched', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const before = useLayoutStore.getState().rateCard;
    const hdmr = screen.getByLabelText(/^HDMR 18 mm/);
    expect(hdmr).toHaveValue(4168);
    await user.clear(hdmr);
    await user.type(hdmr, '3600');
    expect(screen.getByText('₹1,209 per m² on the Rate card')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save rates' }));
    const saved = vi.mocked(useLayoutStore.getState().updateRateCard).mock.calls[0][0];
    expect(saved.boards[0].ratePerSqM).toBe(1209);
    expect(saved.boards.slice(1)).toEqual(before.boards.slice(1));
    expect(saved.hardware).toEqual(before.hardware);
  });

  it('asks before leaving a step with an unsaved change', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const labour = screen.getByLabelText(/^Site installation labour/);
    await user.clear(labour);
    await user.type(labour, '180');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Stay' }));
    expect(screen.getByRole('heading', { name: 'Your main rates', level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Site installation labour/)).toHaveValue(180);

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Leave without saving' }));
    expect(screen.getByRole('heading', { name: 'Your catalogue', level: 1 })).toBeInTheDocument();
    expect(useLayoutStore.getState().updateRateCard).not.toHaveBeenCalled();
  });

  it('Finish later leaves without recording anything, and the step is remembered', async () => {
    const { user, onLater } = setup();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Finish later' }));
    expect(onLater).toHaveBeenCalled();
    expect(finishSetup).not.toHaveBeenCalled();
    expect(localStorage.getItem('setup:step:biz_new')).toBe('1');
  });
});
