// @vitest-environment jsdom
//
// The Usage page (§132, §134): everyone sees their own business's usage
// with a straight-line projection, and which AI services are on (§170).
// The software owner's Clients page (§170): every business's services,
// switched on or off, and its limits and images (moved from Usage). The
// usage functions are mocked: nothing here reaches Supabase.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fetchBusinessRenders, fetchMyAiServices, saveAiServices } from '../../lib/usageAdmin';
import { UsagePage } from '../admin/UsagePage';
import { ClientsPage } from '../admin/ClientsPage';
import { useAuthStore } from '../../store/authStore';

const limits = { images_per_day: 20, images_per_week: 100, images_per_month: 300, tokens_per_day: 500000, tokens_per_week: null, tokens_per_month: 8000000 };

vi.mock('../../lib/usageAdmin', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/usageAdmin')>();
  return {
    ...real,
    fetchMyUsage: vi.fn(async () => ({
      limits,
      used: { images_day: 12, images_week: 12, images_month: 300, tokens_day: 0, tokens_week: 90000, tokens_month: 120000 },
      // Wednesday noon, India time.
      now: new Date('2026-11-04T12:00:00+05:30'),
      typicalTokens: { checked: 100000, quick: 20000 },
    })),
    fetchBusinessRenders: vi.fn(async () => [
      {
        id: 'r1',
        createdAt: '2026-11-02T10:15:00+05:30',
        cameraLabel: 'Camera 1',
        styling: 'styled',
        model: 'gemini-3-pro-image-preview',
        imageUrl: 'https://img.example/r1.png',
        clientName: 'Neha Verma',
        designName: 'Kitchen',
      },
    ]),
    fetchMyAiServices: vi.fn(async () => ({ help: true, images: false, design_agent: false, self_check: false })),
    saveAiServices: vi.fn(async (_id: string, patch: Record<string, boolean>) => ({ help: false, images: false, design_agent: false, self_check: false, ...patch })),
    fetchUsageOverview: vi.fn(async () => ({
      defaults: limits,
      businesses: [
        {
          id: 'b1',
          name: 'Sharma Kitchens',
          own: null,
          limits,
          used: { images_day: 1, images_week: 1, images_month: 1, tokens_day: 0, tokens_week: 0, tokens_month: 0 },
          services: { help: false, images: false, design_agent: false, self_check: false },
          createdAt: '2026-12-29T10:00:00+05:30',
          isDemo: false,
          setupFinished: false,
          members: 2,
          typicalTokens: { checked: 100000, quick: 20000 },
        },
        {
          id: 'demo',
          name: 'Demo Kitchens',
          own: null,
          limits,
          used: { images_day: 0, images_week: 0, images_month: 0, tokens_day: 0, tokens_week: 0, tokens_month: 0 },
          services: { help: false, images: false, design_agent: false, self_check: false },
          createdAt: null,
          isDemo: true,
          setupFinished: true,
          members: 1,
          typicalTokens: { checked: 100000, quick: 20000 },
        },
      ],
    })),
  };
});

beforeEach(() => useAuthStore.setState({ isSuperAdmin: false }));

describe('Usage page', () => {
  it('a normal login sees its own usage and when it runs out, nothing else', async () => {
    render(<UsagePage />);
    expect(await screen.findByText('At this rate: runs out around 8:00 pm today.')).toBeTruthy();
    expect(screen.getByText('Your usage')).toBeTruthy();
    expect(screen.getByText('Limit reached: resets on 1 Dec.')).toBeTruthy();
    expect(screen.getByText('Nothing used yet.')).toBeTruthy();
    expect(screen.getAllByText(/used · no limit/)).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Default limits' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Clients' })).toBeNull();
    expect(screen.queryByText('Sharma Kitchens')).toBeNull();
  });

  it('with Self-checking pictures on, says what’s left in pictures (§177)', async () => {
    vi.mocked(fetchMyAiServices).mockResolvedValue({ help: true, images: true, design_agent: false, self_check: true });
    render(<UsagePage />);
    // All 300 pictures of the month are used: that's the tightest.
    expect(await screen.findByText('No checked pictures left this month.')).toBeTruthy();
    expect(screen.getByText('No quick pictures left this month.')).toBeTruthy();
    vi.mocked(fetchMyAiServices).mockResolvedValue({ help: true, images: false, design_agent: false, self_check: false });
  });

  it('shows which AI services are on for your business, read-only (§170)', async () => {
    render(<UsagePage />);
    const help = await screen.findByText('Help assistant');
    expect(help.parentElement).toHaveTextContent('Help assistant On');
    expect(screen.getByText('AI pictures').parentElement).toHaveTextContent('AI pictures Off');
    expect(screen.getByText('Self-checking pictures').parentElement).toHaveTextContent('Self-checking pictures Off');
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('the software owner is pointed to Clients; every business is there, not here', async () => {
    useAuthStore.setState({ isSuperAdmin: true });
    const onOpenClients = vi.fn();
    const user = userEvent.setup();
    render(<UsagePage onOpenClients={onOpenClients} />);
    await screen.findByText('Your usage');
    expect(screen.queryByText('Sharma Kitchens')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open Clients →' }));
    expect(onOpenClients).toHaveBeenCalled();
  });
});

describe('Clients page (§170)', () => {
  beforeEach(() => {
    useAuthStore.setState({ isSuperAdmin: true });
    vi.mocked(saveAiServices).mockClear();
  });

  it('lists each client with who it is, its limits, and four switches (the demo has none)', async () => {
    render(<ClientsPage />);
    const card = await screen.findByRole('article', { name: 'Sharma Kitchens' });
    expect(card).toHaveTextContent('Approved 29 Dec 2026 · 2 logins · Setup not finished');
    expect(screen.getByRole('heading', { name: 'Default limits' })).toBeTruthy();
    const group = screen.getByRole('group', { name: 'AI services for Sharma Kitchens' });
    expect(within(group).getAllByRole('switch')).toHaveLength(4);
    for (const sw of within(group).getAllByRole('switch')) expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(within(screen.getByRole('article', { name: 'Demo Kitchens' })).queryByRole('switch')).toBeNull();
    expect(screen.getByText(/AI services are always off here/)).toBeTruthy();
  });

  it('a switch saves straight away, one service at a time, and shows what was saved', async () => {
    const user = userEvent.setup();
    render(<ClientsPage />);
    const group = await screen.findByRole('group', { name: 'AI services for Sharma Kitchens' });
    await user.click(within(group).getByRole('switch', { name: 'AI pictures' }));
    expect(saveAiServices).toHaveBeenCalledWith('b1', { images: true });
    expect(within(group).getByRole('switch', { name: 'AI pictures' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('switch', { name: 'Help assistant' })).toHaveAttribute('aria-checked', 'false');
  });

  it('Self-checking pictures: a fourth switch, under AI pictures, off, and it saves (§171)', async () => {
    const user = userEvent.setup();
    render(<ClientsPage />);
    const group = await screen.findByRole('group', { name: 'AI services for Sharma Kitchens' });
    const sw = within(group).getByRole('switch', { name: 'Self-checking pictures' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toHaveTextContent('Checks each picture against the design and improves it. Needs AI pictures on.');
    expect(sw.className).toContain('sm:col-start-2');
    await user.click(sw);
    expect(saveAiServices).toHaveBeenCalledWith('b1', { self_check: true });
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  it('says what each token limit means in pictures (§171)', async () => {
    const user = userEvent.setup();
    render(<ClientsPage />);
    const card = await screen.findByRole('article', { name: 'Sharma Kitchens' });
    // 500,000 a day and 8,000,000 a month; no weekly limit, so nothing there.
    expect(within(card).getByText('about 5 checked pictures or 25 quick ones')).toBeTruthy();
    expect(within(card).getByText('about 80 checked pictures or 400 quick ones')).toBeTruthy();
    // While editing, it follows what's typed.
    await user.click(within(card).getByRole('button', { name: 'Edit limits' }));
    await user.type(within(card).getByRole('textbox', { name: 'Tokens per week' }), '3000000');
    expect(within(card).getByText('about 30 checked pictures or 150 quick ones')).toBeTruthy();
  });

  it('opens a business’s images, with customer and design (§136)', async () => {
    const user = userEvent.setup();
    render(<ClientsPage />);
    const card = await screen.findByRole('article', { name: 'Sharma Kitchens' });
    await user.click(within(card).getByRole('button', { name: 'Images' }));
    expect(await screen.findByText('Neha Verma · Kitchen')).toBeTruthy();
    expect(fetchBusinessRenders).toHaveBeenCalledWith('b1');
    await user.click(screen.getByRole('button', { name: /AI image for Neha Verma/ }));
    expect(screen.getByRole('dialog').textContent).toMatch(/Sharma Kitchens · 2 Nov.*Camera 1 · Styled · gemini-3-pro-image-preview/);
    expect(screen.getByRole('link', { name: /Download/ }).getAttribute('href')).toBe('https://img.example/r1.png');
  });
});
