import type { SignalLevel } from '../types/status';
import { SIGNAL_STYLES } from '../utils/statusStyles';

interface StatusBadgeProps {
  label: string;
  level: SignalLevel;
  size?: 'sm' | 'md';
  /** Force pulse animation on the status dot; defaults to true for 결항 / 전면통제 */
  pulse?: boolean;
  className?: string;
}

const URGENT_LABELS = new Set(['결항', '전면통제']);

export function StatusBadge({
  label,
  level,
  size = 'md',
  pulse,
  className = '',
}: StatusBadgeProps) {
  const theme = SIGNAL_STYLES[level];
  const shouldPulse = pulse ?? URGENT_LABELS.has(label);

  const sizeClasses =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] gap-1.5'
      : 'px-2.5 py-1 text-xs gap-1.5';

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border font-bold leading-none ${theme.bgSoft} ${theme.border} ${theme.text} ${sizeClasses} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`relative flex h-2 w-2 shrink-0 items-center justify-center`}
      >
        {shouldPulse && (
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping ${theme.dot}`}
          />
        )}
        <span
          className={`relative inline-flex h-1.5 w-1.5 rounded-full ${theme.dot} ${
            shouldPulse ? 'motion-safe:animate-pulse' : ''
          }`}
        />
      </span>
      <span>{label}</span>
    </span>
  );
}
