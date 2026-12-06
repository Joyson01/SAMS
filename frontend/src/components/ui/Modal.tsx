import React, { useId } from 'react';
import { useDialog } from './useDialog';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  align?: 'center' | 'top';
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  align = 'center',
  maxWidth = 'md',
}) => {
  const dialogRef = useDialog(isOpen, onClose);
  const titleId = useId();

  if (!isOpen) return null;

  const maxWidthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '4xl': 'max-w-4xl',
  }[maxWidth];

  return (
    <div className={`ui-dialog-viewport fixed inset-0 z-50 flex justify-center bg-scrim/50 ${align === 'top' ? 'items-start' : 'items-center'}`}>
      <div
        className={`sams-glass-panel border border-border ui-dialog rounded-xl shadow-xl w-full ${maxWidthClasses} overflow-hidden flex flex-col`}
        ref={dialogRef}
          tabIndex={-1}
          aria-labelledby={titleId}
          role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="min-w-0 pr-3">
            <h3 id={titleId} className="text-base font-semibold text-text tracking-tight leading-snug break-words">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-text-muted mt-0.5 leading-normal break-words">
                {subtitle}
              </p>
            )}
          </div>
          <IconButton
            label="Close dialog"
            onClick={onClose}
            size="sm"
            variant="ghost"
          >
            <X className="w-4 h-4 text-text-muted hover:text-text" />
          </IconButton>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 px-5 py-3.5 border-t border-border bg-surface-muted/50">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

