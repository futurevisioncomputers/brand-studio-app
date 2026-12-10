import type { SocialPostStatus } from '@brand-studio/shared';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  CircleDot,
  Clock,
  Hand,
  Loader2,
  SkipForward,
} from 'lucide-react';
import type { HelpId } from '../../help/helpText';
import { InfoTip } from './InfoTip';

export const STATUS_META: Record<
  SocialPostStatus,
  {
    label: string;
    chipClass: string;
    helpId: HelpId;
    Icon: typeof Clock;
    spin?: boolean;
  }
> = {
  pending: {
    label: 'Waiting for approval',
    chipClass: 'border-amber-200 bg-amber-50 text-amber-900',
    helpId: 'status.pending',
    Icon: Clock,
  },
  scheduled: {
    label: 'Scheduled',
    chipClass: 'border-sky-200 bg-sky-50 text-sky-900',
    helpId: 'status.scheduled',
    Icon: CalendarCheck,
  },
  manual_queue: {
    label: 'Post by hand',
    chipClass: 'border-purple-200 bg-purple-50 text-purple-900',
    helpId: 'status.manual_queue',
    Icon: Hand,
  },
  posting: {
    label: 'Posting now',
    chipClass: 'border-sky-200 bg-sky-50 text-sky-800',
    helpId: 'status.posting',
    Icon: Loader2,
    spin: true,
  },
  posted: {
    label: 'Posted',
    chipClass: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    helpId: 'status.posted',
    Icon: CheckCircle2,
  },
  partial: {
    label: 'Posted on some',
    chipClass: 'border-amber-200 bg-amber-50 text-amber-900',
    helpId: 'status.partial',
    Icon: CircleDot,
  },
  failed: {
    label: 'Needs fix',
    chipClass: 'border-rose-200 bg-rose-50 text-rose-900',
    helpId: 'status.failed',
    Icon: AlertTriangle,
  },
  skipped: {
    label: 'Skipped',
    chipClass: 'border-stone-200 bg-stone-100 text-slate-600',
    helpId: 'status.skipped',
    Icon: SkipForward,
  },
};

export function StatusChip({
  status,
  showHelpIcons = true,
}: {
  status: SocialPostStatus;
  showHelpIcons?: boolean;
}) {
  const meta = STATUS_META[status];
  const Icon = meta.Icon;
  return (
    <span className="inline-flex items-center gap-0.5">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${meta.chipClass}`}
      >
        <Icon className={`h-3.5 w-3.5 ${meta.spin ? 'animate-spin' : ''}`} />
        <span>{meta.label}</span>
      </span>
      <InfoTip helpId={meta.helpId} label={meta.label} visible={showHelpIcons} />
    </span>
  );
}

/** Formats ISO date/time cleanly for humans: e.g. "Wed 10 Dec, 7:00 PM" */
export function formatHumanSchedule(iso?: string): string {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not scheduled';
  const day = d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const time = d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${day}, ${time.toUpperCase()}`;
}
