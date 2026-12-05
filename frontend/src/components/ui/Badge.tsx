import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'blue' | 'green' | 'amber' | 'red' | 'gray' | 'purple';
  size?: 'sm' | 'md';
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'gray',
  size = 'md',
  dot = false,
  className = '',
  ...props
}) => {
  const sizeClasses = {
    sm: 'text-xs px-2 py-0.5 gap-1.5',
    md: 'text-xs px-2.5 py-0.5 gap-1.5',
  }[size];

  const variantClasses = {
    blue: 'bg-info-soft text-info border-info-border',
    green: 'bg-success-soft text-success border-success-border',
    amber: 'bg-warning-soft text-warning border-warning-border',
    red: 'bg-danger-soft text-danger border-danger-border',
    gray: 'bg-surface-muted text-text border-border',
    purple: 'bg-primary-soft text-primary border-primary-border',
  }[variant];

  const dotClasses = {
    blue: 'bg-info-fill',
    green: 'bg-success-fill',
    amber: 'bg-warning-fill',
    red: 'bg-danger-fill',
    gray: 'bg-control-border',
    purple: 'bg-action',
  }[variant];

  return (
    <span
      className={`inline-flex items-center font-medium border rounded-md select-none ${sizeClasses} ${variantClasses} ${className}`}
      {...props}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClasses}`} />}
      <span className="truncate">{children}</span>
    </span>
  );
};

