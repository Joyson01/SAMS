import React from 'react';
import { Search, X } from 'lucide-react';

export interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder?: string;
  sizeVariant?: 'sm' | 'md';
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  onClear,
  placeholder = 'Search...',
  sizeVariant = 'sm',
  className = '',
  ...props
}) => {
  const handleClear = () => {
    onChange('');
    if (onClear) onClear();
  };

  return (
    <div className={`relative flex items-center ${className}`}>
      <Search
        className={`text-text-muted absolute left-3 pointer-events-none ${
          sizeVariant === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'
        }`}
      />
      <input
        type="search"
        aria-label={props['aria-label'] || placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`w-full bg-surface-muted border border-border rounded-xl pl-9 pr-11 text-text placeholder-text-muted focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary transition-colors ${
          sizeVariant === 'sm' ? 'py-1.5 text-xs' : 'py-2 text-sm'
        }`}
        {...props}
      />
      {value && (
        <button
          type="button"
          onClick={handleClear}
          className="absolute right-0 grid w-11 place-items-center rounded-full text-text-muted hover:text-text-muted hover:bg-surface-strong transition-colors"
          title="Clear search"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};

