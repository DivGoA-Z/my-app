// @vitest-environment jsdom
//
// Screen tests for the rate card (§66). The bugs these guard against
// were real: a Save button at the bottom of a long form that nobody saw,
// and a draft that discarded unsaved edits when a board was added from
// another screen.

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ConfirmDialog } from '../common/ConfirmDialog';
import userEvent from '@testing-library/user-event';
import { RateCardManager } from '../inventory/RateCardManager';
import { resetStore } from '../../test/store';
import { useLayoutStore } from '../../store/layoutStore';

describe('Rate card', () => {
  it('shows the placeholder-rates banner on the seeded rates, naming them', () => {
    resetStore();
    render(<RateCardManager />);
    expect(screen.getByRole('status')).toHaveTextContent('19 rates are still sample prices: Labour — site installation, Labour — fabrication, Hinge,');
  });

  // §168, the gap: changing SOME rates used to clear the warning for all.
  it('changing one rate leaves the warning up for the rest; the rest can be confirmed', async () => {
    const user = userEvent.setup();
    resetStore();
    const card = useLayoutStore.getState().rateCard;
    useLayoutStore.setState({ rateCard: { ...card, hardware: { ...card.hardware, hinge: 90 } } });
    render(
      <>
        <RateCardManager />
        <ConfirmDialog />
      </>
    );
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('18 rates are still sample prices');
    expect(banner).not.toHaveTextContent('Hinge,');
    // Each hardware and glass row still a sample is tagged.
    expect(screen.getAllByText('Sample')).toHaveLength(10);

    await user.click(within(banner).getByRole('button', { name: 'These are my real prices' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Keep these 18 sample prices as yours?');
    await user.click(within(dialog).getByRole('button', { name: 'Yes, these are my prices' }));
    expect(useLayoutStore.getState().markRatesChecked).toHaveBeenCalledWith(expect.arrayContaining(['hardware:basket', 'board:board-hdmr-6', 'glass:clear']));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it("can't confirm the samples with unsaved edits on the card", async () => {
    const user = userEvent.setup();
    resetStore();
    render(<RateCardManager />);
    await user.clear(screen.getAllByRole('spinbutton')[0]);
    await user.type(screen.getAllByRole('spinbutton')[0], '7');
    expect(within(screen.getByRole('status')).getByRole('button', { name: 'These are my real prices' })).toBeDisabled();
    expect(screen.getByText('Save your changes first.')).toBeInTheDocument();
  });

  it('an edit shows the unsaved bar and enables Save; saving sends the draft and clears it', async () => {
    const user = userEvent.setup();
    const store = resetStore();
    render(<RateCardManager />);
    expect(screen.queryByText(/Unsaved changes\. Quotes use the old rates/)).not.toBeInTheDocument();
    for (const b of screen.getAllByRole('button', { name: 'Save rates' })) expect(b).toBeDisabled();

    const edge = screen.getByLabelText(/Edge banding/);
    await user.clear(edge);
    await user.type(edge, '12');

    expect(screen.getByText(/Unsaved changes\. Quotes use the old rates/)).toBeInTheDocument();
    // One save action, floating at the bottom while there are edits (§77).
    await user.click(screen.getByRole('button', { name: 'Save rates' }));

    expect(store.updateRateCard).toHaveBeenCalledTimes(1);
    expect(useLayoutStore.getState().rateCard.edgeBandingRatePerM).toBe(12);
    expect(screen.queryByText(/Unsaved changes\. Quotes use the old rates/)).not.toBeInTheDocument();
  });

  it('keeps unsaved edits when a board is added from elsewhere (catalogue "+ Add a new board…")', async () => {
    const user = userEvent.setup();
    resetStore();
    render(<RateCardManager />);
    const edge = screen.getByLabelText(/Edge banding/);
    await user.clear(edge);
    await user.type(edge, '9');

    const { rateCard } = useLayoutStore.getState();
    useLayoutStore.setState({
      rateCard: { ...rateCard, boards: [...rateCard.boards, { id: 'new-25', material: 'HDMR', thicknessMm: 25, ratePerSqM: 1900 }] },
    });

    expect(await screen.findByDisplayValue('9')).toBeInTheDocument();
    expect(screen.getByText(/Unsaved changes\. Quotes use the old rates/)).toBeInTheDocument();
  });

  it('the waste switch changes what the page explains', async () => {
    const user = userEvent.setup();
    resetStore();
    render(<RateCardManager />);
    const group = screen.getByRole('radiogroup', { name: 'Sheet waste on quotes' });
    const calculated = [...group.querySelectorAll('button')].find((b) => /calculated/i.test(b.textContent ?? ''))!;
    await user.click(calculated);
    expect(screen.getByText(/Nothing to fill in: every quote measures it/)).toBeInTheDocument();
  });
});
