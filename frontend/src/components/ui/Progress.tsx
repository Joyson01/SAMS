import React from 'react';

export interface ProgressProps {
  value: number; // 0 to 100
  max?: number;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'blue' | 'green' | 'amber' | 'red' | 'auto';
  showLabel?: boolean;
  className?: string;
}

export const Progress: React.FC<ProgressProps> = ({
  value,
  max = 100,
  size = 'md',
  variant = 'auto',
  showLabel = false,
  className = '',
}) => {
  const percentage = Math.min(100, Math.max(0, Math.round((value / Math.max(1, max)) * 100)));

  const sizeClasses = {
    sm: 'h-1',
    md: 'h-1.5',
    lg: 'h-2.5',
  }[size];

  let barColor = 'bg-info-fill';
  if (variant === 'green') {
    barColor = 'bg-success-fill';
  } else if (variant === 'amber') {
    barColor = 'bg-warning-fill';
  } else if (variant === 'red') {
    barColor = 'bg-danger-fill';
  } else if (variant === 'auto') {
    if (percentage >= 75) {
      barColor = 'bg-success-fill';
    } else if (percentage >= 60) {
      barColor = 'bg-warning-fill';
    } else {
      barColor = 'bg-danger-fill';
    }
  }

  return (
    <div className={`w-full ${className}`}>
      {showLabel && (
        <div className="flex items-center justify-between text-xs font-semibold text-text mb-1">
          <span>Progress</span>
          <span className="font-mono">{percentage}%</span>
        </div>
      )}
      <div role="progressbar" aria-label="Progress" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100} className={`w-full bg-surface-muted rounded-full overflow-hidden ${sizeClasses}`}>
        <div
          className={`h-full origin-left rounded-full transition-transform duration-200 ${barColor}`}
          style={{ transform: `scaleX(${percentage / 100})` }}
        />
      </div>
    </div>
  );
};

