import React from 'react';
import { Button } from './Button';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionIcon?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  actionIcon,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col items-start gap-2 border border-border rounded-lg bg-surface p-5 sm:p-6 ${className}`}
    >
      {icon && (
        <div className="grid size-8 place-items-center rounded-md bg-surface-muted text-text-muted">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-text">{title}</h3>
      {description && (
        <p className="text-sm text-text-muted max-w-prose leading-relaxed">{description}</p>
      )}
      {actionLabel && onAction && (
        <div className="mt-2">
          <Button size="sm" variant="primary" onClick={onAction} icon={actionIcon}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
};

