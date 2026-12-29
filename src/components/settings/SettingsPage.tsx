// src/components/settings/SettingsPage.tsx
//
// The business and the account (§70, §73, §78, §94). Rate card and
// Workshop used to be tabs here; you moved them onto the sidebar on
// 3 Oct. Business details are what the quote PDF prints in its header:
// name, phone, logo, and the GSTIN when the business chooses to print it
// (not every business is GST-registered, or wants it on a quote).

import { UserRound } from 'lucide-react';
import { PageHeader } from '../shell/AppShell';
import { SectionCard } from '../common/SectionCard';
import { Button } from '../ui/button';
import { useAuthStore } from '../../store/authStore';
import { BusinessDetailsCards } from './BusinessDetailsCards';
import { FitRulesCard } from './FitRulesCard';

export function SettingsPage() {
  const email = useAuthStore((s) => s.session?.user.email);
  const signOut = useAuthStore((s) => s.signOut);

  return (
    <div className="flex flex-col gap-6 px-4 py-6 md:px-8 lg:px-10 lg:py-8">
      <PageHeader title="Settings" subtitle="Your business and account" />
      <div className="flex max-w-2xl flex-col gap-6">
        <BusinessDetailsCards />

        <FitRulesCard />

        <SectionCard Icon={UserRound} title="Account" description="The login you're using on this device.">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col">
              <span className="text-[13px] text-muted-foreground">Signed in as</span>
              <span className="text-[15px] font-semibold">{email ?? '—'}</span>
            </div>
            <Button variant="outline" size="touch" onClick={() => signOut()}>
              Sign out
            </Button>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
