// src/components/auth/ResendEmail.tsx
//
// "Didn't get it? Resend the email" (asked for 29 Dec 2026), on both
// check-your-email screens and where sign-in says the address isn't
// confirmed. Supabase lets one address request an email only once a
// minute (and its built-in sender only a few an hour on the free plan,
// docs/AFTER_FIRST_CUSTOMERS.md), so the button waits a minute after each
// send, and says so, rather than letting a second press fail.

import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { friendlyEmailError } from '../../lib/emailErrors';

const WAIT_S = 60;

export function ResendEmail({ send, startWaiting = true }: { send: () => Promise<void>; startWaiting?: boolean }) {
  // Counts down after the first email too (it was just sent).
  const [left, setLeft] = useState(startWaiting ? WAIT_S : 0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (left <= 0) return;
    const t = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [left]);

  async function resend() {
    setBusy(true);
    setNote(null);
    try {
      await send();
      setNote({ ok: true, text: 'Sent again. It can take a few minutes; check spam too.' });
      setLeft(WAIT_S);
    } catch (err) {
      setNote({ ok: false, text: friendlyEmailError(err instanceof Error ? err.message : 'Couldn’t send the email.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Button variant="secondary" size="touch-lg" onClick={resend} disabled={busy || left > 0}>
        {busy ? 'Sending…' : left > 0 ? `Resend the email (in ${left}s)` : 'Resend the email'}
      </Button>
      {note && <p className={note.ok ? 'text-[13px] text-muted-foreground' : 'text-[13px] font-medium text-destructive'}>{note.text}</p>}
    </div>
  );
}
