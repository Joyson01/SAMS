import React from 'react';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'text' | 'circular' | 'rectangular';
}

export const Skeleton: React.FC<SkeletonProps> = ({
  variant = 'rectangular',
  className = '',
  ...props
}) => {
  const variantClasses = {
    text: 'h-3 w-full rounded',
    circular: 'rounded-full',
    rectangular: 'rounded-lg',
  }[variant];

  return (
    <div
      className={`animate-pulse bg-surface-strong/80 ${variantClasses} ${className}`}
      {...props}
    />
  );
};


export function PageSkeleton({ label = 'Loading page', rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div role="status" className="overflow-hidden rounded-lg border border-border bg-surface">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="divide-y divide-border">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex items-center gap-4 px-4 py-3">
            <Skeleton variant="text" className="!w-12 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton variant="text" className={row % 2 === 0 ? '!w-2/3' : '!w-3/4'} />
              <Skeleton variant="text" className="!w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
