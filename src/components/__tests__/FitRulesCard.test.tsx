// @vitest-environment jsdom
//
// Settings → Fitting a wall (§163): shows the defaults until saved, saves
// an edit, and refuses limits that make no sense. Store actions are
// spies: nothing reaches Supabase.

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetStore } from '../../test/store';
import { useLayoutStore } from '../../store/layoutStore';
import { FitRulesCard } from '../settings/FitRulesCard';

describe('Fitting a wall (§163)', () => {
  it('offers the defaults until saved, then saves an edit', async () => {
    const user = userEvent.setup();
    resetStore();
    render(<FitRulesCard />);
    expect(screen.getByText(/Using the usual settings/)).toBeInTheDocument();
    const filler = screen.getByLabelText(/Filler up to/);
    expect(filler).toHaveValue(100);
    await user.clear(filler);
    await user.type(filler, '75');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(useLayoutStore.getState().saveFitRules).toHaveBeenCalledWith({ fillerMaxMm: 75, customWidthMinMm: 300, customWidthMaxMm: 1000 });
    expect(useLayoutStore.getState().fitRules).toEqual({ fillerMaxMm: 75, customWidthMinMm: 300, customWidthMaxMm: 1000 });
  });

  it('refuses a filler wider than 300 mm', async () => {
    const user = userEvent.setup();
    resetStore({ fitRules: { fillerMaxMm: 100, customWidthMinMm: 300, customWidthMaxMm: 1000 } });
    render(<FitRulesCard />);
    expect(screen.queryByText(/Using the usual settings/)).toBeNull();
    const filler = screen.getByLabelText(/Filler up to/);
    await user.clear(filler);
    await user.type(filler, '400');
    expect(screen.getByText(/gap, not a filler/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
