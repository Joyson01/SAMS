import React from 'react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  options?: SelectOption[];
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, helperText, options, children, className = '', id, ...props }, ref) => {
    const generatedId = React.useId();
    const selectId = id || generatedId;

    return (
      <div className="min-w-0 w-full space-y-1.5">
        {label && (
          <label htmlFor={selectId} className="block text-sm font-medium text-text">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          aria-invalid={!!error}
          aria-describedby={error || helperText ? `${selectId}-hint` : undefined}
          className={`w-full bg-surface border text-base sm:text-sm rounded-lg px-3 py-2 text-text transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary disabled:bg-surface-muted disabled:text-text-muted cursor-pointer shadow-2xs ${
            error ? 'border-danger focus:ring-danger' : 'border-[rgb(var(--control-border))]'
          } ${className}`}
          {...props}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        {error ? (
          <p id={`${selectId}-hint`} className="text-xs text-danger font-medium">{error}</p>
        ) : helperText ? (
          <p id={`${selectId}-hint`} className="text-xs text-text-muted">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Select.displayName = 'Select';

