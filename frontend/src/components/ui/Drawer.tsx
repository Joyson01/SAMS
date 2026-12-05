import React, { useId } from 'react';
import { useDialog } from './useDialog';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: 'md' | 'lg' | 'xl';
}

export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'md',
}) => {
  const dialogRef = useDialog(isOpen, onClose);
  const titleId = useId();

  if (!isOpen) return null;

  const widthClasses = {
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
  }[width];

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-scrim/45"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 flex max-w-full sm:pl-10">
        <div
          className={`ui-drawer w-screen ${widthClasses} bg-surface border-l border-border shadow-2xl flex flex-col`}
          ref={dialogRef}
          tabIndex={-1}
          aria-labelledby={titleId}
          role="dialog"
          aria-modal="true"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-surface">
            <div className="min-w-0 pr-3">
              <h3 id={titleId} className="text-base font-semibold text-text tracking-tight break-words">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-text-muted mt-0.5 break-words">{subtitle}</p>
              )}
            </div>
            <IconButton label="Close panel" onClick={onClose} size="sm" variant="ghost">
              <X className="w-4 h-4 text-text-muted hover:text-text" />
            </IconButton>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5">{children}</div>

          {/* Footer */}
          {footer && (
            <div className="p-4 border-t border-border bg-surface-muted/50 flex items-center justify-between gap-2.5">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

