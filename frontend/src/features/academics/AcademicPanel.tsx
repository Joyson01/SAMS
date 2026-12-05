import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '../../components/ui';

export function AcademicPanel({ title, icon, action, onOpen, children }: {
  title: string;
  icon?: ReactNode;
  action?: string;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="campus-panel flex min-w-0 flex-col rounded-[var(--radius-card)] border border-border bg-surface p-4 sm:p-5">
      <header className="mb-3 flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="flex min-w-0 flex-1 basis-36 items-center gap-2.5 text-base font-semibold tracking-tight sm:text-lg">
          {icon && <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">{icon}</span>}
          <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
        </h2>
        {action && onOpen && (
          <Button size="sm" variant="ghost" className="min-h-11 !text-primary" onClick={onOpen}>
            <span className="inline-flex items-center gap-1">{action}<ChevronRight size={14} className="shrink-0 rtl:rotate-180" aria-hidden="true" /></span>
          </Button>
        )}
      </header>
      {children}
    </section>
  );
}
