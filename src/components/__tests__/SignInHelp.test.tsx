// @vitest-environment jsdom
//
// Asked for 29 Dec 2026: see the password while typing it; resend an
// email that didn't arrive; and say why a sign-up with an address that
// already has an account gets no email. The auth store's actions are
// spies; nothing reaches Supabase.

import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoginScreen } from '../auth/LoginScreen';
import { SetNewPasswordScreen } from '../auth/SetNewPasswordScreen';
import { useAuthStore } from '../../store/authStore';
import { friendlyEmailError } from '../../lib/emailErrors';

// The countdown ticks once a second, each tick scheduled after the last
// one renders, so time is moved a second at a time.
async function waitOneMinute() {
  for (let i = 0; i < 61; i++) {
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
  }
}

function setAuth(overrides: Partial<ReturnType<typeof useAuthStore.getState>>) {
  useAuthStore.setState({
    session: null,
    isLoading: false,
    error: null,
    passwordRecovery: false,
    recoveryLinkError: null,
    signIn: vi.fn(async () => {}),
    signUp: vi.fn(async () => ({ needsEmailConfirmation: true })),
    resendConfirmation: vi.fn(async () => {}),
    sendPasswordReset: vi.fn(async () => {}),
    setNewPassword: vi.fn(async () => {}),
    ...overrides,
  });
}

describe('Show password', () => {
  it('hidden by default; the eye button shows and hides it', async () => {
    const user = userEvent.setup();
    setAuth({});
    render(<LoginScreen />);
    const box = screen.getByLabelText('Password');
    expect(box).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(box).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(box).toHaveAttribute('type', 'password');
  });

  it('on Set a new password too, each box on its own', async () => {
    const user = userEvent.setup();
    setAuth({});
    render(<SetNewPasswordScreen />);
    expect(screen.getAllByRole('button', { name: 'Show password' })).toHaveLength(2);
    await user.click(screen.getAllByRole('button', { name: 'Show password' })[0]);
    expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Type it again')).toHaveAttribute('type', 'password');
  });
});

describe('Resend the email', () => {
  it('after creating an account: explains the no-email case; resend waits a minute, then sends', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const resendConfirmation = vi.fn(async () => {});
    setAuth({ resendConfirmation });
    render(<LoginScreen />);
    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await user.type(screen.getByLabelText('Your name'), 'Asha');
    await user.type(screen.getByLabelText('Business name'), 'Asha Kitchens');
    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByText(/If this address already has an account, no new email is sent/)).toBeInTheDocument();
    const resend = screen.getByRole('button', { name: /Resend the email \(in 60s\)/ });
    expect(resend).toBeDisabled();
    await waitOneMinute();
    await user.click(screen.getByRole('button', { name: 'Resend the email' }));
    expect(resendConfirmation).toHaveBeenCalledWith('asha@example.com');
    // The send is async: wait for it, not the same tick (flaky until 2 Jan 2027).
    expect(await screen.findByText(/Sent again/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend the email \(in \d+s\)/ })).toBeDisabled();
    vi.useRealTimers();
  });

  it('a sign-in refused as "Email not confirmed" says so plainly and offers it straight away', async () => {
    const user = userEvent.setup();
    const resendConfirmation = vi.fn(async () => {});
    setAuth({ resendConfirmation, error: 'Email not confirmed' });
    render(<LoginScreen />);
    await user.type(screen.getByLabelText('Email'), 'ravi@example.com');
    expect(screen.getByText(/isn’t confirmed yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resend the email' }));
    expect(resendConfirmation).toHaveBeenCalledWith('ravi@example.com');
  });

  it('the reset email can be resent too', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const sendPasswordReset = vi.fn(async () => {});
    setAuth({ sendPasswordReset });
    render(<LoginScreen />);
    await user.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitOneMinute();
    await user.click(screen.getByRole('button', { name: 'Resend the email' }));
    expect(sendPasswordReset).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe('friendlyEmailError', () => {
  it("says Supabase's limits in words", () => {
    expect(friendlyEmailError('email rate limit exceeded')).toMatch(/try again in an hour/);
    expect(friendlyEmailError('For security purposes, you can only request this after 42 seconds.')).toBe('Please wait 42 seconds before asking again.');
    expect(friendlyEmailError('Something else')).toBe('Something else');
  });
});
