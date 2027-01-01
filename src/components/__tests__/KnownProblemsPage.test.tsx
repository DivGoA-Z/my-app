// @vitest-environment jsdom
//
// The Known problems page (§173, spec Step 3): the owner's words, the AI's
// wording to approve, and nothing used until "Use this". The data functions
// are mocked: nothing here reaches Supabase or the Worker.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KnownProblemsPage } from '../admin/KnownProblemsPage';
import { rewriteKnownProblem, saveKnownProblem, setProblemUseFor, type KnownProblem } from '../../lib/pictureCheck/knownProblems';
import { wordsKey } from '../../lib/pictureCheck/knownProblemRules';
import * as confirmModule from '../../store/confirmDialogStore';
import { useAuthStore } from '../../store/authStore';

const chimney: KnownProblem = {
  id: 'kp-chimney-hob',
  whatGoesWrong: "The chimney and hob don't line up or match in size",
  shouldLookLike: 'The chimney hangs on the wall above the hob, lined up with it, at the designed width',
  area: 'appliances',
  severity: 'must',
  useFor: 'everyone',
  ai: { picture: 'The chimney hangs above the hob.', check: 'Is the chimney shifted?', repair: 'Redraw the chimney above the hob.' },
  approvedWords: wordsKey("The chimney and hob don't line up or match in size", 'The chimney hangs on the wall above the hob, lined up with it, at the designed width', 'appliances'),
  createdAt: '2027-01-01T00:00:00Z',
};
const draft: KnownProblem = { ...chimney, id: 'kp-draft', whatGoesWrong: 'Stools look plastic', shouldLookLike: 'Wooden stools', area: 'surfaces', useFor: 'testing', ai: null, approvedWords: null };

vi.mock('../../lib/pictureCheck/knownProblems', () => ({
  listKnownProblems: vi.fn(async () => [chimney, draft]),
  rewriteKnownProblem: vi.fn(),
  saveKnownProblem: vi.fn(async (id: string | null, words: Record<string, string>, _b: string | null, approve?: KnownProblem['ai']) => ({
    ...draft,
    ...words,
    id: id ?? 'new-id',
    ai: approve ?? null,
    approvedWords: approve ? wordsKey(words.whatGoesWrong, words.shouldLookLike, words.area as never) : null,
  })),
  setProblemUseFor: vi.fn(async (id: string, useFor: string) => ({ ...draft, id, useFor })),
  deleteKnownProblem: vi.fn(),
}));

const tapWording = {
  picture: 'The tap has a curved spout that reaches over the sink bowl.',
  check: 'Look at the tap above the sink. Is its spout absent?',
  repair: 'Add a curved spout to the tap so it reaches over the sink bowl.',
};

async function addTap(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Add a problem/ }));
  const form = screen.getByRole('region', { name: 'Add a problem' });
  await user.type(within(form).getByLabelText(/What goes wrong\?/), 'Tap is missing its spout');
  await user.type(within(form).getByLabelText(/What should it look like\?/), 'A curved spout over the sink');
  return form;
}

beforeEach(() => {
  vi.mocked(saveKnownProblem).mockClear();
  vi.mocked(rewriteKnownProblem).mockReset();
  vi.mocked(setProblemUseFor).mockClear();
  useAuthStore.setState({ businessId: 'biz_default' });
});

describe('Known problems page', () => {
  it('lists each problem, whether it is in use, and what the AI reads', async () => {
    const user = userEvent.setup();
    render(<KnownProblemsPage />);
    const row = await screen.findByRole('article', { name: chimney.whatGoesWrong });
    expect(row).toHaveTextContent('In use.');
    expect(screen.getByRole('article', { name: 'Stools look plastic' })).toHaveTextContent('Not in use yet: no approved AI wording.');
    expect(screen.getByText(/2 of 15 switched on/)).toBeTruthy();
    await user.click(within(row).getByRole('button', { name: 'Show what the AI reads' }));
    expect(row).toHaveTextContent('For making the picture');
    expect(row).toHaveTextContent('The chimney hangs above the hob.');
    expect(screen.getByText('Changes apply to the next picture. Don’t write customer details here.')).toBeTruthy();
  });

  it('Next shows the AI’s wording beside your words; nothing is saved until Use this', async () => {
    vi.mocked(rewriteKnownProblem).mockResolvedValue({ ok: tapWording });
    const user = userEvent.setup();
    render(<KnownProblemsPage />);
    const form = await addTap(user);
    await user.click(within(form).getByRole('button', { name: 'Next' }));
    expect(rewriteKnownProblem).toHaveBeenCalledWith(expect.objectContaining({ whatGoesWrong: 'Tap is missing its spout', area: 'appliances' }));
    expect(within(form).getByText('What the AI will read')).toBeTruthy();
    expect(within(form).getByLabelText(/For making the picture/)).toHaveValue(tapWording.picture);
    expect(within(form).getByText('Tap is missing its spout')).toBeTruthy();
    expect(saveKnownProblem).not.toHaveBeenCalled();
    // Edit one text, then approve.
    const repair = within(form).getByLabelText(/For repairing the picture/);
    await user.clear(repair);
    await user.type(repair, 'Add a curved spout to the tap.');
    await user.click(within(form).getByRole('button', { name: 'Use this' }));
    expect(saveKnownProblem).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ whatGoesWrong: 'Tap is missing its spout', useFor: 'testing' }),
      'biz_default',
      { ...tapWording, repair: 'Add a curved spout to the tap.' }
    );
    expect(await screen.findByRole('article', { name: 'Tap is missing its spout' })).toHaveTextContent('In use.');
  });

  it('a question from the AI keeps the form open', async () => {
    vi.mocked(rewriteKnownProblem).mockResolvedValue({ question: 'Which tap: the sink tap or the purifier tap?' });
    const user = userEvent.setup();
    render(<KnownProblemsPage />);
    const form = await addTap(user);
    await user.click(within(form).getByRole('button', { name: 'Next' }));
    expect(within(form).getByRole('status')).toHaveTextContent('Can you be more specific? Which tap: the sink tap or the purifier tap?');
    expect(within(form).getByLabelText(/What goes wrong\?/)).toHaveValue('Tap is missing its spout');
    expect(saveKnownProblem).not.toHaveBeenCalled();
  });

  it('a failed rewrite keeps your words as a draft, never as the AI wording', async () => {
    vi.mocked(rewriteKnownProblem).mockRejectedValue(new Error('The AI service can’t be reached right now.'));
    const user = userEvent.setup();
    render(<KnownProblemsPage />);
    const form = await addTap(user);
    await user.click(within(form).getByRole('button', { name: 'Next' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Saved, but not in use yet. Try the rewrite again.');
    expect(saveKnownProblem).toHaveBeenCalledWith(null, expect.objectContaining({ whatGoesWrong: 'Tap is missing its spout' }), 'biz_default');
    expect(vi.mocked(saveKnownProblem).mock.calls[0]).toHaveLength(3);
  });

  it('switching to Everyone asks first', async () => {
    const confirm = vi.spyOn(confirmModule, 'confirmDialog').mockResolvedValue(false);
    const user = userEvent.setup();
    render(<KnownProblemsPage />);
    const row = await screen.findByRole('article', { name: 'Stools look plastic' });
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Use it for' }), 'everyone');
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'This changes pictures for every business. Continue?' }));
    expect(setProblemUseFor).not.toHaveBeenCalled();
    confirm.mockResolvedValue(true);
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Use it for' }), 'everyone');
    expect(setProblemUseFor).toHaveBeenCalledWith('kp-draft', 'everyone');
    confirm.mockRestore();
  });

  it('changing only how serious it is saves without a rewrite', async () => {
    const user = userEvent.setup();
    render(<KnownProblemsPage />);
    const row = await screen.findByRole('article', { name: chimney.whatGoesWrong });
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('region', { name: 'Edit a problem' });
    await user.selectOptions(within(form).getByLabelText('How serious?'), 'minor');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(rewriteKnownProblem).not.toHaveBeenCalled();
    expect(saveKnownProblem).toHaveBeenCalledWith('kp-chimney-hob', expect.objectContaining({ severity: 'minor' }), 'biz_default');
  });
});
