import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { HelpId } from '../../help/helpText';
import { InfoTip } from './InfoTip';

/**
 * Typed Form Field wrapper requiring a valid helpId at compile time.
 */
export function Field({
  label,
  helpId,
  showHelpIcons = true,
  hint,
  error,
  children,
  className = '',
}: {
  label: string;
  helpId: HelpId;
  showHelpIcons?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center gap-1">
        <span className="text-sm font-semibold text-slate-800">{label}</span>
        <InfoTip helpId={helpId} label={label} visible={showHelpIcons} />
      </div>
      {children}
      {hint && !error && <p className="text-[13px] text-slate-500">{hint}</p>}
      {error && <p className="text-[13px] font-semibold text-rose-700">{error}</p>}
    </div>
  );
}

/**
 * Typed Action Button with adjacent external (i) InfoTip (so tapping (i) never fires the action).
 */
export function ActionButton({
  helpId,
  helpLabel,
  showHelpIcons = true,
  variant = 'primary',
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  helpId: HelpId;
  helpLabel?: string;
  showHelpIcons?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
  children: ReactNode;
}) {
  const variantCls =
    variant === 'primary'
      ? 'bg-slate-900 text-white hover:bg-slate-800 shadow-xs'
      : variant === 'danger'
        ? 'border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
        : 'border border-stone-300 bg-white text-slate-800 hover:bg-stone-50';

  return (
    <span className="inline-flex items-center gap-0.5">
      <button
        type="button"
        {...rest}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${variantCls} ${className}`}
      >
        {children}
      </button>
      <InfoTip helpId={helpId} label={helpLabel} visible={showHelpIcons} />
    </span>
  );
}

export function SlideOverDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="studio-animate-in flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-5">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Close drawer"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-stone-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-6">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  tone = 'danger',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  tone?: 'danger' | 'amber';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="studio-animate-in w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
        <p className="text-sm leading-relaxed text-slate-600">{message}</p>
        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-stone-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-11 rounded-xl px-5 py-2 text-sm font-bold text-white ${
              tone === 'amber' ? 'bg-amber-700 hover:bg-amber-800' : 'bg-rose-700 hover:bg-rose-800'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { message: string; actionLabel?: string; onAction?: () => void } | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="studio-animate-in fixed bottom-20 right-4 z-50 flex max-w-md items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xl lg:bottom-6 lg:right-6"
    >
      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
      <span className="flex-1">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={() => {
            toast.onAction?.();
            onDismiss();
          }}
          className="rounded-lg bg-white/15 px-2.5 py-1 text-xs font-extrabold text-teal-200 hover:bg-white/25"
        >
          {toast.actionLabel}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss message"
        onClick={onDismiss}
        className="rounded-lg p-1 text-slate-400 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function EmptyStateCard({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-slate-500">
        {icon}
      </div>
      <h3 className="mt-4 text-base font-extrabold text-slate-900">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-500">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
