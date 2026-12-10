import { useState, type ReactNode } from 'react';
import { ArrowRight, CheckCircle2, HelpCircle, Info, Sparkles } from 'lucide-react';
import type { HelpId } from '../../help/helpText';
import { InfoTip } from '../ui/InfoTip';

export interface OptionCardSpec<T extends string> {
  value: T;
  title: string;
  shortDesc: string;
  whenToChoose: string;
  outcomeBadge: string;
  outcomeTone?: 'teal' | 'indigo' | 'amber' | 'slate' | 'emerald';
  avoidNote?: string;
  icon?: ReactNode;
  disabled?: boolean;
  disabledReason?: string;
}

const BADGE_TONES = {
  teal: 'bg-teal-50 text-teal-800 border-teal-200',
  indigo: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  amber: 'bg-amber-50 text-amber-900 border-amber-200',
  slate: 'bg-stone-100 text-slate-700 border-stone-200',
  emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
} as const;

/**
 * Interactive visual option selector.
 * Hovering or clicking any option card updates a clear plain-language inspector
 * showing what the option does, when to pick it, and when NOT to pick it.
 */
export function InteractiveOptionCards<T extends string>({
  label,
  helperText,
  value,
  onChange,
  options,
  columns = 2,
  helpId,
  showHelpIcons = true,
}: {
  label: string;
  helperText?: string;
  value: T;
  onChange: (next: T) => void;
  options: OptionCardSpec<T>[];
  columns?: 2 | 3 | 4;
  helpId?: HelpId;
  showHelpIcons?: boolean;
}) {
  const [hoveredValue, setHoveredValue] = useState<T | null>(null);
  const inspected =
    options.find((o) => o.value === (hoveredValue ?? value)) ??
    options.find((o) => o.value === value) ??
    options[0];

  const gridCols =
    columns === 4
      ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4'
      : columns === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2';

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center gap-1">
          <p className="text-sm font-bold text-slate-900">{label}</p>
          {helpId && <InfoTip helpId={helpId} label={label} visible={showHelpIcons} />}
        </div>
        {helperText && <p className="mt-0.5 text-xs text-slate-500">{helperText}</p>}
      </div>

      <div className={`grid gap-3 ${gridCols}`}>
        {options.map((opt) => {
          const selected = opt.value === value;
          const tone = BADGE_TONES[opt.outcomeTone ?? 'slate'];
          return (
            <button
              key={opt.value}
              type="button"
              disabled={opt.disabled}
              onClick={() => onChange(opt.value)}
              onMouseEnter={() => setHoveredValue(opt.value)}
              onMouseLeave={() => setHoveredValue(null)}
              onFocus={() => setHoveredValue(opt.value)}
              onBlur={() => setHoveredValue(null)}
              className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition-all ${
                selected
                  ? 'border-teal-700 bg-teal-50/60 ring-2 ring-teal-700/15 shadow-xs'
                  : 'border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/70'
              } ${opt.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {opt.icon && (
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                          selected ? 'bg-teal-700 text-white' : 'bg-stone-100 text-slate-700 group-hover:bg-stone-200'
                        }`}
                      >
                        {opt.icon}
                      </span>
                    )}
                    <span className="text-sm font-extrabold text-slate-900">{opt.title}</span>
                  </div>
                  {selected && <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-700" />}
                </div>
                <p className="text-xs leading-relaxed text-slate-600">{opt.shortDesc}</p>
              </div>

              <div className="mt-3 pt-2 border-t border-stone-100">
                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${tone}`}>
                  {opt.disabled && opt.disabledReason ? opt.disabledReason : opt.outcomeBadge}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {inspected && (
        <div className="studio-animate-in rounded-2xl border border-stone-200 bg-stone-50/90 px-4 py-3.5 text-xs text-slate-700">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-extrabold text-slate-900">
              <Info className="h-4 w-4 text-teal-700" />
              {hoveredValue && hoveredValue !== value ? `Previewing "${inspected.title}":` : `Selected "${inspected.title}":`}
            </span>
            <span>{inspected.whenToChoose}</span>
          </div>
          {inspected.avoidNote && (
            <p className="mt-1.5 text-slate-500">
              <strong className="text-slate-700">Skip this if:</strong> {inspected.avoidNote}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Clear positive On/Off toggle card that explicitly shows both states ("When ON" vs "When OFF")
 * so users never guess what happens if they check or uncheck an option.
 */
export function InteractiveToggleCard({
  title,
  description,
  checked,
  onChange,
  onSummary,
  offSummary,
  tone = 'teal',
  helpId,
  showHelpIcons = true,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  onSummary: string;
  offSummary: string;
  tone?: 'teal' | 'indigo' | 'amber';
  helpId?: HelpId;
  showHelpIcons?: boolean;
}) {
  const activeBorder =
    tone === 'indigo'
      ? 'border-indigo-300 bg-indigo-50/60'
      : tone === 'amber'
        ? 'border-amber-300 bg-amber-50/60'
        : 'border-teal-300 bg-teal-50/60';

  return (
    <label
      className={`flex cursor-pointer flex-col justify-between gap-3 rounded-2xl border p-4 transition-all ${
        checked ? activeBorder : 'border-stone-200 bg-white hover:border-stone-300'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            <p className="text-sm font-bold text-slate-900">{title}</p>
            {helpId && <InfoTip helpId={helpId} label={title} visible={showHelpIcons} />}
          </div>
          <p className="text-xs leading-relaxed text-slate-600">{description}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0 pt-0.5">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            className="h-5 w-5 rounded border-stone-300 accent-teal-700"
          />
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 text-xs pt-1">
        <div
          className={`rounded-xl border px-3 py-2 ${
            checked ? 'border-teal-200 bg-white font-semibold text-teal-900' : 'border-stone-200/70 bg-stone-50/60 text-slate-400'
          }`}
        >
          <span className="font-extrabold uppercase text-[10px] tracking-wider block">If Selected (ON)</span>
          {onSummary}
        </div>
        <div
          className={`rounded-xl border px-3 py-2 ${
            !checked ? 'border-slate-300 bg-white font-semibold text-slate-800' : 'border-stone-200/70 bg-stone-50/60 text-slate-400'
          }`}
        >
          <span className="font-extrabold uppercase text-[10px] tracking-wider block">If Unchecked (OFF)</span>
          {offSummary}
        </div>
      </div>
    </label>
  );
}

/**
 * Live 3-step visual workflow preview so users can see the exact journey of their post/setting.
 */
export function WorkflowRoutePreview({
  title = 'What happens next with your current choices',
  steps,
}: {
  title?: string;
  steps: { label: string; detail: string; status: 'done' | 'active' | 'manual' | 'auto' }[];
}) {
  const pillStyle = (status: 'done' | 'active' | 'manual' | 'auto') => {
    switch (status) {
      case 'done':
        return 'border-emerald-200 bg-emerald-50 text-emerald-900';
      case 'manual':
        return 'border-indigo-200 bg-indigo-50 text-indigo-900';
      case 'auto':
        return 'border-teal-200 bg-teal-50 text-teal-900';
      default:
        return 'border-amber-200 bg-amber-50 text-amber-900';
    }
  };

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
      <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-500">
        <Sparkles className="h-4 w-4 text-teal-700" /> {title}
      </p>
      <div className="flex flex-col gap-2.5 md:flex-row md:items-stretch">
        {steps.map((step, idx) => (
          <div key={step.label} className="flex flex-1 items-center gap-2">
            <div className={`flex-1 rounded-xl border px-3.5 py-3 ${pillStyle(step.status)}`}>
              <p className="text-xs font-extrabold">
                {idx + 1}. {step.label}
              </p>
              <p className="mt-1 text-xs opacity-90 leading-snug">{step.detail}</p>
            </div>
            {idx < steps.length - 1 && (
              <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-400 md:block" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Expandable plain-language guide drawer for technical IDs, tokens, and concepts.
 */
export function InteractiveGuideTip({
  prompt,
  children,
}: {
  prompt: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/80 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3.5 py-2.5 font-bold text-slate-700 hover:text-slate-950"
      >
        <span className="inline-flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-teal-700" />
          {prompt}
        </span>
        <span className="text-[11px] font-extrabold text-teal-800">{open ? 'Hide guide' : 'Show guide'}</span>
      </button>
      {open && (
        <div className="studio-animate-in border-t border-stone-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-600 rounded-b-xl">
          {children}
        </div>
      )}
    </div>
  );
}

export function StudioPageHeader({
  title,
  subtitle,
  brandColor,
  actions,
}: {
  title: string;
  subtitle: string;
  brandColor?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200/80 pb-6">
      <div className="space-y-1.5 max-w-3xl">
        <div className="flex items-center gap-2.5">
          {brandColor && (
            <span
              className="h-3.5 w-3.5 rounded-full ring-4 ring-white shadow-xs"
              style={{ backgroundColor: brandColor }}
            />
          )}
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{title}</h1>
        </div>
        <p className="text-sm leading-relaxed text-slate-600">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}
