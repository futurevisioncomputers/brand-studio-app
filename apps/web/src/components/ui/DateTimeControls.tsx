import { useState } from 'react';
import { Calendar, Clock, Plus, X } from 'lucide-react';

/**
 * Opens the browser's visual calendar/clock/month popup immediately when any part of a
 * native date, time, month, or datetime-local input is clicked.
 */
export function openNativePicker(el: HTMLInputElement | null | undefined): void {
  if (!el) return;
  const pickerEl = el as HTMLInputElement & { showPicker?: () => void };
  if (typeof pickerEl.showPicker !== 'function') return;
  try {
    pickerEl.showPicker();
  } catch {
    // Some headless/older browsers throw if showPicker is restricted; ignore gracefully.
  }
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (IST), offset by `daysFromToday`.
 */
export function istDateKeyOffset(daysFromToday = 0): string {
  const target = new Date(Date.now() + daysFromToday * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '12';
  const day = parts.find((p) => p.type === 'day')?.value ?? '10';
  return `${year}-${month}-${day}`;
}

export function formatShortIstDateChip(dateKey: string): string {
  const dt = new Date(`${dateKey}T12:00:00+05:30`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  });
}

export function istMonthKeyOffset(monthsOffset = 0): string {
  const nowParts = istDateKeyOffset(0).split('-').map(Number);
  const d = new Date(Date.UTC(nowParts[0], nowParts[1] - 1 + monthsOffset, 15));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

const DEFAULT_TIME_PRESETS = ['09:30', '11:30', '14:00', '18:30', '19:00', '20:30'] as const;

/**
 * Interactive Date & Time selector (IST).
 * Lets users tap quick date chips, click visual Calendar (type="date") or Clock (type="time")
 * pickers instead of typing, while keeping a synced `datetime-local` input for accessibility.
 */
export function ScheduleDateTimePicker({
  value,
  onChange,
  bestTimes = [],
  accessibleLabel = 'Proposed Date & Time',
}: {
  value: string;
  onChange: (nextDatetimeLocal: string) => void;
  bestTimes?: string[];
  accessibleLabel?: string;
}) {
  const datePart = value && value.includes('T') ? value.slice(0, 10) : '';
  const timePart = value && value.includes('T') ? value.slice(11, 16) : '';
  const fallbackTime = bestTimes[0] || '19:00';

  const quickDates = [
    { label: 'Today', dateKey: istDateKeyOffset(0) },
    { label: 'Tomorrow', dateKey: istDateKeyOffset(1) },
    { label: 'In 2 days', dateKey: istDateKeyOffset(2) },
    { label: 'Next week', dateKey: istDateKeyOffset(7) },
  ];

  function updateDate(nextDate: string) {
    if (!nextDate) {
      onChange('');
      return;
    }
    onChange(`${nextDate}T${timePart || fallbackTime}`);
  }

  function updateTime(nextTime: string) {
    if (!nextTime) return;
    const baseDate = datePart || istDateKeyOffset(0);
    onChange(`${baseDate}T${nextTime}`);
  }

  return (
    <div className="space-y-3">
      {/* Synced native datetime-local for screen readers & combined selection */}
      <input
        aria-label={accessibleLabel}
        type="datetime-local"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="sr-only"
      />

      {/* Quick selectable Date Chips */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
          <Calendar className="h-3.5 w-3.5 text-teal-700" /> Quick date:
        </span>
        {quickDates.map((q) => {
          const active = datePart === q.dateKey;
          return (
            <button
              key={q.label}
              type="button"
              onClick={() => updateDate(q.dateKey)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-stone-300 bg-stone-50 text-slate-800 hover:border-teal-600 hover:bg-teal-50'
              }`}
            >
              {q.label} ({formatShortIstDateChip(q.dateKey)})
            </button>
          );
        })}
      </div>

      {/* Clickable Visual Date + Time Pickers */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-xs font-bold text-slate-600">
          <span>Select date (click to open calendar)</span>
          <input
            type="date"
            aria-label="Select publish date"
            value={datePart}
            onClick={(e) => openNativePicker(e.currentTarget)}
            onChange={(e) => updateDate(e.target.value)}
            className="w-full cursor-pointer rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 hover:border-teal-600"
          />
        </label>

        <label className="block space-y-1 text-xs font-bold text-slate-600">
          <span>Select time in IST (click to pick clock)</span>
          <input
            type="time"
            aria-label="Select publish time"
            value={timePart}
            onClick={(e) => openNativePicker(e.currentTarget)}
            onChange={(e) => updateTime(e.target.value)}
            className="w-full cursor-pointer rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 hover:border-teal-600"
          />
        </label>
      </div>

      {/* Recommended Best Times */}
      {bestTimes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
            <Clock className="h-3.5 w-3.5 text-teal-700" /> Best times:
          </span>
          {bestTimes.map((slot) => {
            const active = timePart === slot;
            return (
              <button
                key={slot}
                type="button"
                onClick={() => updateTime(slot)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-stone-300 bg-stone-50 text-slate-800 hover:border-teal-600 hover:bg-teal-50'
                }`}
              >
                {slot} IST
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Interactive Time Slots Picker (IST).
 * Lets admins pick posting times with a clock input + 1-click preset buttons instead of typing comma-separated text.
 */
export function TimeSlotsPicker({
  values,
  onChange,
  emptyLabel = 'No custom slots selected yet (uses brand default)',
}: {
  values: string[];
  onChange: (next: string[]) => void;
  emptyLabel?: string;
}) {
  const [draftTime, setDraftTime] = useState('19:00');

  function addTime(slot: string) {
    const clean = slot.trim();
    if (!clean) return;
    if (values.includes(clean)) return;
    onChange([...values, clean].sort());
  }

  function removeTime(slot: string) {
    onChange(values.filter((v) => v !== slot));
  }

  return (
    <div className="space-y-2.5">
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {values.map((slot) => (
            <span
              key={slot}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-extrabold text-teal-900"
            >
              <Clock className="h-3.5 w-3.5" />
              {slot} IST
              <button
                type="button"
                aria-label={`Remove ${slot} IST`}
                onClick={() => removeTime(slot)}
                className="rounded-full p-0.5 text-teal-700 hover:bg-teal-200 hover:text-teal-950"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500">{emptyLabel}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="time"
          aria-label="Pick posting time"
          value={draftTime}
          onClick={(e) => openNativePicker(e.currentTarget)}
          onChange={(e) => setDraftTime(e.target.value)}
          className="cursor-pointer rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900"
        />
        <button
          type="button"
          onClick={() => addTime(draftTime)}
          className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" /> Add time
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-slate-400">Quick add:</span>
        {DEFAULT_TIME_PRESETS.map((preset) => {
          const exists = values.includes(preset);
          return (
            <button
              key={preset}
              type="button"
              disabled={exists}
              onClick={() => addTime(preset)}
              className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-500 hover:bg-teal-50 disabled:opacity-40"
            >
              + {preset}
            </button>
          );
        })}
      </div>
    </div>
  );
}
