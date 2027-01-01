// src/components/admin/UsagePage.tsx
//
// The Usage page. Everyone sees "Your usage" (§134): their own business's
// use, its limits, and when it will run out at the current rate, and
// which AI services are on for it (§170). Every business's limits and
// services moved to the software owner's Clients page (§170).

import { PageHeader } from '../shell/AppShell';
import { YourUsage } from './YourUsage';
import { YourAiServices } from './YourAiServices';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../ui/button';

export function UsagePage({ onOpenClients }: { onOpenClients?: () => void }) {
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  return (
    // pb-24: room below the last row for the floating Help button.
    <div className="flex flex-col gap-5 px-4 pt-6 pb-24 md:px-8 lg:px-10 lg:pt-8">
      <PageHeader title="Usage" subtitle="Your AI usage and limits" />
      {isSuperAdmin && onOpenClients && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          Every business's AI services and limits are on Clients.
          <Button variant="link" className="h-auto p-0 text-[13px]" onClick={onOpenClients}>
            Open Clients →
          </Button>
        </p>
      )}
      <YourAiServices />
      <YourUsage />
    </div>
  );
}
