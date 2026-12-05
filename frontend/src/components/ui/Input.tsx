import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, leftIcon, rightIcon, className = '', id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;

    return (
      <div className="min-w-0 w-full space-y-1.5">
        {label && (
          <label htmlFor={inputId} className="block text-sm font-medium text-text">
            {label}
          </label>
        )}
        <div className="relative rounded-lg shadow-2xs">
          {leftIcon && (
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-text-muted">
              {leftIcon}
            </div>
          )}
          <input
            ref={ref}
            id={inputId}
          aria-invalid={!!error}
          aria-describedby={error || helperText ? `${inputId}-hint` : undefined}
            className={`w-full bg-surface border text-base sm:text-sm rounded-lg px-3 py-2 text-text placeholder-text-muted transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary disabled:bg-surface-muted disabled:text-text-muted ${
              leftIcon ? 'pl-9' : ''
            } ${rightIcon ? 'pr-12' : ''} ${
              error ? 'border-danger focus:ring-danger focus:border-danger' : 'border-[rgb(var(--control-border))]'
            } ${className}`}
            {...props}
          />
          {rightIcon && (
            <div className="absolute inset-y-0 right-0 flex items-center text-text-muted">
              {rightIcon}
            </div>
          )}
        </div>
        {error ? (
          <p id={`${inputId}-hint`} className="text-xs text-danger font-medium">{error}</p>
        ) : helperText ? (
          <p id={`${inputId}-hint`} className="text-xs text-text-muted">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';

