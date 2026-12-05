import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost' | 'subtle';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  className = '',
  disabled,
  ...props
}) => {
  const baseClasses =
    'ui-press min-w-0 inline-flex items-center justify-center font-medium rounded-lg transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed select-none cursor-pointer';

  const sizeClasses = {
    sm: 'text-xs px-3 py-2 gap-2',
    md: 'text-sm px-4 py-2 gap-2',
    lg: 'text-sm sm:text-base px-4 py-2.5 gap-2.5',
  }[size];

  const variantClasses = {
    primary: 'bg-primary hover:opacity-90 text-primary-foreground shadow-xs border border-transparent',
    secondary: 'bg-surface hover:bg-surface-muted text-text border border-border shadow-xs',
    outline: 'bg-transparent hover:bg-surface-muted text-text border border-border',
    danger: 'bg-danger-fill hover:bg-danger-fill text-on-solid shadow-xs border border-danger',
    ghost: 'bg-transparent hover:bg-surface-muted text-text-muted hover:text-text border-transparent',
    subtle: 'bg-surface-muted hover:bg-surface-strong text-text border-transparent',
  }[variant];

  return (
    <button
      type="button"
      aria-busy={loading}
      disabled={disabled || loading}
      className={`${baseClasses} ${sizeClasses} ${variantClasses} ${className}`}
      {...props}
    >
      {loading ? (
        <svg
          className="animate-spin -ml-0.5 mr-1.5 h-3.5 w-3.5 text-current"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          />
        </svg>
      ) : icon ? (
        <span className="shrink-0">{icon}</span>
      ) : null}
      <span className="min-w-0 break-words">{children}</span>
    </button>
  );
};

