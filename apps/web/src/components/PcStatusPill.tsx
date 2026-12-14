import { pcStatusBadge, type PcStatus } from '@brand-studio/shared';
import { Monitor, MonitorOff } from 'lucide-react';

const TONE: Record<ReturnType<typeof pcStatusBadge>['tone'], string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  warn: 'border-amber-300 bg-amber-50 text-amber-900',
  off: 'border-rose-300 bg-rose-50 text-rose-800',
  unknown: 'border-stone-200 bg-stone-50 text-slate-600',
};
const DOT: Record<ReturnType<typeof pcStatusBadge>['tone'], string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  off: 'bg-rose-500',
  unknown: 'bg-stone-400',
};

/** Owner 2026-12-14: the PC helper's state in the header, from the server's PC signal. */
export default function PcStatusPill({ status }: { status: PcStatus }) {
  const b = pcStatusBadge(status);
  const Icon = b.tone === 'off' ? MonitorOff : Monitor;
  return (
    <span
      role="status"
      aria-live="polite"
      title={b.detail}
      className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold ${TONE[b.tone]}`}
    >
      <span className={`h-2 w-2 rounded-full ${DOT[b.tone]}`} aria-hidden="true" />
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline">{b.text}</span>
      <span className="sr-only sm:hidden">{b.text}</span>
    </span>
  );
}
