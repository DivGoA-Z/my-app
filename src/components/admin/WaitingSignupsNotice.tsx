// src/components/admin/WaitingSignupsNotice.tsx
//
// On the software owner's Home (§166): "2 people are waiting for access",
// so a sign-up isn't left on the waiting screen because nobody looked.
// Nothing tells the owner otherwise (no email on sign-up yet). Renders
// nothing for anyone else, and nothing when nobody is waiting or the
// list can't be loaded (the Sign-ups page shows that error).

import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button } from '../ui/button';
import { useAuthStore } from '../../store/authStore';
import { fetchWaitingSignups } from '../../lib/signups';

export function WaitingSignupsNotice({ onReview }: { onReview: () => void }) {
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let live = true;
    fetchWaitingSignups().then(
      (d) => live && setCount(d.waiting.length),
      () => {}
    );
    return () => {
      live = false;
    };
  }, [isSuperAdmin]);

  if (!isSuperAdmin || count === 0) return null;
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4 shadow-card">
      <p className="flex items-center gap-2.5 text-[15px] font-semibold">
        <UserPlus className="size-5 text-primary" />
        {count === 1 ? '1 person is' : `${count} people are`} waiting for access
      </p>
      <Button size="touch" onClick={onReview}>
        Review sign-ups
      </Button>
    </section>
  );
}
