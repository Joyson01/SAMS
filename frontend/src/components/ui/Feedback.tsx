import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { Button } from './Button';

export function Feedback({
  children, tone = 'info', actionLabel = 'Try again', onAction,
}: {
  children: ReactNode;
  tone?: 'danger' | 'success' | 'info';
  actionLabel?: string;
  onAction?: () => void;
}) {
  const styles = {
    danger: 'border-danger-border bg-danger-soft text-danger',
    success: 'border-success-border bg-success-soft text-success',
    info: 'border-info-border bg-info-soft text-info',
  }[tone];
  const Icon = tone === 'danger' ? AlertCircle : tone === 'success' ? CheckCircle2 : Info;
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-3 text-sm ${styles}`}>
      <Icon size={18} className="shrink-0" aria-hidden="true" />
      <div className="min-w-[10ch] flex-1 break-words">{children}</div>
      {onAction && <Button variant="secondary" size="sm" onClick={onAction}>{actionLabel}</Button>}
    </div>
  );
}
