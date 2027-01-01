// src/components/admin/YourAiServices.tsx
//
// Which AI services are on for the signed-in person's business (§170),
// on everyone's Usage page, so "Help isn't turned on for your business"
// is never a surprise. Read-only: only the software owner switches them
// (Clients page). Renders nothing until read, or if it can't be read
// (schema.sql not re-run).

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { SectionCard } from '../common/SectionCard';
import { AI_SERVICES, fetchMyAiServices, type AiServices } from '../../lib/usageAdmin';
import { cn } from '@/lib/utils';

export function YourAiServices() {
  const [services, setServices] = useState<AiServices | null>(null);
  useEffect(() => {
    let live = true;
    fetchMyAiServices().then((s) => live && setServices(s));
    return () => {
      live = false;
    };
  }, []);
  if (!services) return null;
  return (
    <SectionCard Icon={Sparkles} title="AI services" description="What your business can use. To turn one on or off, ask the software owner.">
      <ul className="grid gap-2 sm:grid-cols-3">
        {AI_SERVICES.map((s) => (
          <li key={s.key} className={cn('flex flex-col rounded-xl border border-border px-3 py-2.5', s.under && 'sm:col-start-2')}>
            <span className="text-[14px] font-semibold">
              {s.label}{' '}
              <span className={cn('text-[12px] font-semibold', services[s.key] ? 'text-primary' : 'text-muted-foreground')}>{services[s.key] ? 'On' : 'Off'}</span>
            </span>
            <span className="text-[12px] text-muted-foreground">{s.hint}</span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
