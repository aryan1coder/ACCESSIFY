import React, {useId} from 'react';
import {AlertCircle, AlertTriangle, CheckCircle2, Info, ShieldAlert} from 'lucide-react';
import {VISION_SAFETY_DISCLAIMER} from '../constants';

export interface ToggleSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

export function ToggleSwitch({
  id,
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: ToggleSwitchProps) {
  const generatedId = useId();
  const switchId = id ?? generatedId;
  const descriptionId = description ? `${switchId}-desc` : undefined;

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        <label
          htmlFor={switchId}
          className={`block text-sm font-semibold text-[var(--ink)] ${
            disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
          }`}
        >
          {label}
        </label>
        {description && (
          <p
            id={descriptionId}
            className="mt-0.5 text-xs sm:text-sm text-[var(--ink-muted)] leading-relaxed"
          >
            {description}
          </p>
        )}
      </div>

      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className={`relative inline-flex h-[28px] min-h-[28px] w-[48px] shrink-0 items-center rounded-full border transition-colors duration-state-change ease-state-change focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        } ${
          checked
            ? 'bg-[var(--accent)] border-[var(--accent)]'
            : 'bg-[var(--surface-subtle)] border-[var(--border-strong)]'
        }`}
      >
        <span
          data-switch-thumb=""
          aria-hidden="true"
          className={`pointer-events-none inline-block h-[22px] w-[22px] rounded-full shadow-sm transition-transform duration-state-change ease-state-change ${
            checked
              ? 'translate-x-[23px] bg-[var(--accent-ink)]'
              : 'translate-x-[3px] bg-[var(--surface)] border border-[var(--border)]'
          }`}
        />
      </button>
    </div>
  );
}

export type StatusBannerTone = 'info' | 'success' | 'warning' | 'error';

export interface StatusBannerProps {
  tone: StatusBannerTone;
  title?: string;
  children: React.ReactNode;
  role?: 'alert' | 'status';
  action?: React.ReactNode;
  className?: string;
}

const TONE_STYLES: Record<
  StatusBannerTone,
  {
    icon: React.ComponentType<{className?: string; 'aria-hidden'?: boolean}>;
    container: string;
    iconColor: string;
    titleColor: string;
  }
> = {
  info: {
    icon: Info,
    container:
      'bg-[var(--accent-soft)]/70 border-[var(--accent)]/25 text-[var(--ink)]',
    iconColor: 'text-[var(--accent)]',
    titleColor: 'text-[var(--ink)]',
  },
  success: {
    icon: CheckCircle2,
    container:
      'bg-[var(--success-soft)] border-[var(--success)]/30 text-[var(--success-ink)]',
    iconColor: 'text-[var(--success)]',
    titleColor: 'text-[var(--success-ink)]',
  },
  warning: {
    icon: AlertTriangle,
    container:
      'bg-[var(--warning-soft)] border-[var(--warning)]/35 text-[var(--warning-ink)]',
    iconColor: 'text-[var(--warning)]',
    titleColor: 'text-[var(--warning-ink)]',
  },
  error: {
    icon: AlertCircle,
    container:
      'bg-[var(--danger-soft)] border-[var(--danger)]/35 text-[var(--danger-soft-ink)]',
    iconColor: 'text-[var(--danger)]',
    titleColor: 'text-[var(--danger-soft-ink)]',
  },
};

export function StatusBanner({
  tone,
  title,
  children,
  role,
  action,
  className = '',
}: StatusBannerProps) {
  const styles = TONE_STYLES[tone];
  const Icon = styles.icon;
  const resolvedRole = role ?? (tone === 'error' || tone === 'warning' ? 'alert' : 'status');

  return (
    <div
      role={resolvedRole}
      className={`hc-border rounded-[14px] border px-3.5 py-3 flex items-start gap-2.5 ${styles.container} ${className}`.trim()}
    >
      <Icon className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${styles.iconColor}`} aria-hidden={true} />
      <div className="min-w-0 flex-1 text-sm leading-relaxed">
        {title && (
          <p className={`font-display font-semibold mb-0.5 ${styles.titleColor}`}>{title}</p>
        )}
        <div>{children}</div>
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

export interface VisionSafetyNoticeProps {
  compact?: boolean;
  className?: string;
}

export function VisionSafetyNotice({
  compact = false,
  className = '',
}: VisionSafetyNoticeProps) {
  if (compact) {
    return (
      <div
        role="note"
        aria-label="Vision Assistant safety notice"
        className={`hc-border rounded-[12px] border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-3 py-2 flex items-start gap-2 text-xs text-[var(--warning-ink)] leading-relaxed ${className}`.trim()}
      >
        <ShieldAlert
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]"
          aria-hidden={true}
        />
        <p>
          <strong className="font-semibold">Safety notice:</strong> {VISION_SAFETY_DISCLAIMER}
        </p>
      </div>
    );
  }

  return (
    <StatusBanner
      tone="warning"
      role="status"
      title="Important Mobility & Safety Notice"
      className={className}
    >
      {VISION_SAFETY_DISCLAIMER}
    </StatusBanner>
  );
}
