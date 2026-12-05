import React from 'react';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  variant?: 'pill' | 'underline';
  size?: 'sm' | 'md';
  className?: string;
}

export const Tabs: React.FC<TabsProps> = ({
  items,
  activeId,
  onChange,
  variant = 'pill',
  size = 'sm',
  className = '',
}) => {
  if (variant === 'underline') {
    return (
      <div className={`flex max-w-full flex-wrap items-center gap-x-4 border-b border-border ${className}`}>
        {items.map((tab) => {
          const isActive = tab.id === activeId;
          return (
            <button
              aria-pressed={isActive}
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`ui-press flex items-center gap-2 pb-2.5 px-1 border-b-2 font-medium text-xs sm:text-sm transition-colors cursor-pointer ${
                isActive
                  ? 'border-primary text-primary font-semibold'
                  : 'border-transparent text-text-muted hover:text-text'
              }`}
            >
              {tab.icon && <span className="shrink-0">{tab.icon}</span>}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-xs font-medium ${
                    isActive ? 'bg-surface-muted text-text' : 'bg-surface-muted text-text-muted'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={`inline-flex max-w-full flex-wrap items-center gap-1 bg-surface-muted p-1 rounded-lg text-xs font-medium text-text-muted ${className}`}
    >
      {items.map((tab) => {
        const isActive = tab.id === activeId;
        return (
          <button
              aria-pressed={isActive}
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`ui-press flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
              isActive
                ? 'sams-glass-panel text-text font-semibold shadow-xs'
                : 'hover:text-text text-text-muted'
            } ${size === 'sm' ? 'text-xs' : 'text-sm'}`}
          >
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={`ml-1 px-1.5 py-0.5 rounded-full text-xs font-medium ${
                  isActive ? 'bg-surface-muted text-text' : 'bg-surface-strong text-text-muted'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

