// @vitest-environment jsdom
//
// The line under a picture (§177, spec Step 7): "Matches your design",
// "2 things to look at" (a list, closed at first, whose faults outline
// their area), or "Not checked"; and the steps while a checked picture is
// made. The saved-images list is mocked: nothing here reaches Supabase.

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RenderDialog, type RenderJob } from '../canvas3d/RenderDialog';
import type { DesignRender } from '../../lib/renders';
import type { Fault, Verdict } from '../../lib/pictureCheck/decide';
import { useAuthStore } from '../../store/authStore';

vi.mock('../../lib/renders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/renders')>()),
  listRenders: vi.fn(async () => []),
}));

const picture: DesignRender = { id: 'r1', layoutId: 'l1', cameraLabel: 'Camera 1', styling: 'bare', model: 'm', imageUrl: 'https://img.example/r1.png', imagePath: 'b/l1/r1.png', createdAt: '2027-01-02T10:00:00Z', promptName: null, jobId: 'j1', checkStatus: 'has_faults' };
const fault = (key: string, words: string, boxes: Fault['boxes'] = []): Fault => ({ key, severity: 'must', category: 'missing', words, itemIds: [], boxes, mask: 'item', grow: 0.02, rank: 1 });
const verdict = (faults: Fault[]): Verdict => ({ checked: true, layoutWrong: false, looksFake: false, lightingWrong: false, fakeSigns: [], lightSigns: [], faults, checkedThings: 24 });
const show = (job: RenderJob) => render(<RenderDialog open onOpenChange={() => {}} layoutId="l1" job={job} designName="Kitchen" />);

describe('the line under a checked picture', () => {
  it('matches: green, with how many things were checked', () => {
    show({ state: 'done', render: { ...picture, checkStatus: 'matches' }, check: { status: 'matches', verdict: verdict([]), quick: false } });
    expect(screen.getByText('Matches your design')).toBeTruthy();
    expect(screen.getByText(/24 things checked/)).toBeTruthy();
  });

  it('things to look at: the list starts closed; tapping a fault outlines its area', async () => {
    const user = userEvent.setup();
    const v = verdict([fault('m', 'The chimney is missing.', [[100, 200, 300, 400]]), { ...fault('u', 'Couldn’t tell: handle shape.'), severity: 'minor' }]);
    show({ state: 'done', render: picture, check: { status: 'has_faults', verdict: v, quick: false } });
    const toggle = screen.getByRole('button', { name: /2 things to look at/ });
    expect(screen.queryByText('The chimney is missing.')).toBeNull();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Nowhere in particular: nothing to outline.
    expect(screen.getByRole('button', { name: 'Couldn’t tell: handle shape.' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'The chimney is missing.' }));
    const box = document.body.querySelector<HTMLElement>('[aria-hidden].border-amber-400');
    expect(box?.style.top).toBe('10%');
    expect(box?.style.left).toBe('20%');
    expect(box?.style.width).toBe('20%');
    // The download is the clean picture: the outline is drawn over it, never into it.
    expect(screen.getByAltText('AI image of Kitchen').getAttribute('src')).toBe(picture.imageUrl);
  });

  it('a check that didn’t finish, and a quick picture: "Not checked"', () => {
    const { unmount } = show({ state: 'done', render: { ...picture, checkStatus: 'not_checked' }, check: { status: 'not_checked', verdict: null, quick: false } });
    expect(screen.getByText('Not checked')).toBeTruthy();
    expect(screen.getByText(/The check didn’t finish\. Compare it with your design before sharing\./)).toBeTruthy();
    unmount();
    show({ state: 'done', render: { ...picture, checkStatus: 'not_checked' }, check: { status: 'not_checked', verdict: null, quick: true } });
    expect(screen.getByText('Not checked')).toBeTruthy();
    expect(screen.getByText(/Compare it with your design before sharing\./)).toBeTruthy();
    expect(screen.queryByText(/didn’t finish/)).toBeNull();
  });

  it('why it wasn’t checked: grey, for the software owner only', () => {
    const job: RenderJob = { state: 'done', render: { ...picture, checkStatus: 'not_checked' }, check: { status: 'not_checked', verdict: null, quick: false, reasons: ['start-a not checked: compare: The check took too long.'] } };
    useAuthStore.setState({ isSuperAdmin: false });
    const { unmount } = show(job);
    expect(screen.queryByText(/took too long/)).toBeNull();
    unmount();
    useAuthStore.setState({ isSuperAdmin: true });
    show(job);
    expect(screen.getByText('start-a not checked: compare: The check took too long.')).toBeTruthy();
    useAuthStore.setState({ isSuperAdmin: false });
  });

  it('never says guaranteed or verified', () => {
    show({ state: 'done', render: { ...picture, checkStatus: 'matches' }, check: { status: 'matches', verdict: verdict([]), quick: false } });
    expect(document.body.textContent).not.toMatch(/guarantee|verified/i);
  });
});

describe('while a checked picture is made', () => {
  it('shows the step, and that it usually takes 1–3 minutes', () => {
    show({ state: 'working', cameraLabel: 'Camera 1', step: 'Making two pictures…', checked: true });
    expect(screen.getByText(/Making two pictures…/)).toBeTruthy();
    expect(screen.getByText(/Usually 1–3 minutes/)).toBeTruthy();
  });
  it('without Self-checking pictures, as before', () => {
    show({ state: 'working', cameraLabel: 'Camera 1' });
    expect(screen.getByText(/Making the image from Camera 1…/)).toBeTruthy();
    expect(screen.getByText(/Usually 20–60 seconds/)).toBeTruthy();
  });
});
