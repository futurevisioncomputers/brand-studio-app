import { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, Plus, X } from 'lucide-react';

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
const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const PICKER_HOURS = [
  { val: '07', label: '7 AM' },
  { val: '08', label: '8 AM' },
  { val: '09', label: '9 AM' },
  { val: '10', label: '10 AM' },
  { val: '11', label: '11 AM' },
  { val: '12', label: '12 PM' },
  { val: '13', label: '1 PM' },
  { val: '14', label: '2 PM' },
  { val: '15', label: '3 PM' },
  { val: '16', label: '4 PM' },
  { val: '17', label: '5 PM' },
  { val: '18', label: '6 PM' },
  { val: '19', label: '7 PM' },
  { val: '20', label: '8 PM' },
  { val: '21', label: '9 PM' },
  { val: '22', label: '10 PM' },
] as const;
const PICKER_MINUTES = ['00', '15', '30', '45'] as const;

/**
 * Interactive Date input with an in-page clickable Calendar popup grid (`type="date"` + visual grid fallback)
 * so picking a date works visually in every browser and embedded webview.
 */
export function DatePickerWithCalendar({
  value,
  onChange,
  ariaLabel = 'Select date',
}: {
  value: string;
  onChange: (nextDateKey: string) => void;
  ariaLabel?: string;
}) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const initialMonth = value && /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : istMonthKeyOffset(0);
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const todayKey = istDateKeyOffset(0);

  const calendarGrid = useMemo(() => {
    const [y, m] = viewMonth.split('-').map(Number);
    const year = Number.isFinite(y) ? y : 2026;
    const monthIdx = Number.isFinite(m) ? m - 1 : 11;
    const firstWeekday = new Date(Date.UTC(year, monthIdx, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const label = new Date(Date.UTC(year, monthIdx, 1)).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const cells: (null | { day: number; dateKey: string })[] = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({
        day: d,
        dateKey: `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      });
    }
    return { label, year, monthIdx, cells };
  }, [viewMonth]);

  function shiftMonth(delta: number) {
    const d = new Date(Date.UTC(calendarGrid.year, calendarGrid.monthIdx + delta, 1));
    setViewMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <input
          type="date"
          aria-label={ariaLabel}
          value={value}
          onClick={(e) => openNativePicker(e.currentTarget)}
          onChange={(e) => {
            onChange(e.target.value);
            if (e.target.value && /^\d{4}-\d{2}/.test(e.target.value)) {
              setViewMonth(e.target.value.slice(0, 7));
            }
          }}
          className="w-full cursor-pointer rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 hover:border-teal-600"
        />
        <button
          type="button"
          aria-label="Open calendar grid"
          onClick={() => {
            if (value && /^\d{4}-\d{2}/.test(value)) setViewMonth(value.slice(0, 7));
            setCalendarOpen((o) => !o);
          }}
          className={`inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition ${
            calendarOpen
              ? 'border-teal-700 bg-teal-700 text-white'
              : 'border-stone-300 bg-stone-50 text-slate-700 hover:border-teal-600 hover:bg-teal-50'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          <span>Calendar</span>
        </button>
      </div>

      {calendarOpen && (
        <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-lg space-y-2.5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous calendar month"
              onClick={() => shiftMonth(-1)}
              className="rounded-lg border border-stone-200 p-1 text-slate-600 hover:bg-stone-100"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-extrabold text-slate-900">{calendarGrid.label}</span>
            <button
              type="button"
              aria-label="Next calendar month"
              onClick={() => shiftMonth(1)}
              className="rounded-lg border border-stone-200 p-1 text-slate-600 hover:bg-stone-100"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-extrabold text-slate-400">
            {WEEKDAY_LABELS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {calendarGrid.cells.map((cell, idx) =>
              cell ? (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => {
                    onChange(cell.dateKey);
                    setCalendarOpen(false);
                  }}
                  className={`h-8 rounded-lg text-xs font-bold transition ${
                    value === cell.dateKey
                      ? 'bg-teal-700 text-white'
                      : cell.dateKey === todayKey
                        ? 'border border-teal-500 bg-teal-50 text-teal-900 hover:bg-teal-100'
                        : 'text-slate-700 hover:bg-stone-100'
                  }`}
                >
                  {cell.day}
                </button>
              ) : (
                <span key={`empty-${idx}`} />
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Interactive Time input with an in-page clickable Hour & Minute clock grid (IST).
 */
export function TimePickerWithClock({
  value,
  onChange,
  ariaLabel = 'Select time',
}: {
  value: string;
  onChange: (nextTime: string) => void;
  ariaLabel?: string;
}) {
  const [clockOpen, setClockOpen] = useState(false);
  const currentHour = value && value.includes(':') ? value.slice(0, 2) : '19';
  const currentMin = value && value.includes(':') ? value.slice(3, 5) : '00';

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <input
          type="time"
          aria-label={ariaLabel}
          value={value}
          onClick={(e) => openNativePicker(e.currentTarget)}
          onChange={(e) => onChange(e.target.value)}
          className="w-full cursor-pointer rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 hover:border-teal-600"
        />
        <button
          type="button"
          aria-label="Open clock time selector"
          onClick={() => setClockOpen((o) => !o)}
          className={`inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition ${
            clockOpen
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-stone-300 bg-stone-50 text-slate-700 hover:border-teal-600 hover:bg-teal-50'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>Time</span>
        </button>
      </div>

      {clockOpen && (
        <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-lg space-y-2.5">
          <div>
            <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Hour (IST)
            </p>
            <div className="grid grid-cols-4 gap-1">
              {PICKER_HOURS.map((h) => (
                <button
                  key={h.val}
                  type="button"
                  onClick={() => onChange(`${h.val}:${PICKER_MINUTES.includes(currentMin as '00') ? currentMin : '00'}`)}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                    currentHour === h.val
                      ? 'bg-slate-900 text-white'
                      : 'border border-stone-200 bg-stone-50 text-slate-700 hover:bg-teal-50'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Minutes
            </p>
            <div className="grid grid-cols-4 gap-1">
              {PICKER_MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onChange(`${currentHour}:${m}`);
                    setClockOpen(false);
                  }}
                  className={`rounded-lg py-1.5 text-xs font-bold transition ${
                    currentMin === m
                      ? 'bg-teal-700 text-white'
                      : 'border border-stone-200 bg-stone-50 text-slate-700 hover:bg-teal-50'
                  }`}
                >
                  :{m}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Interactive Date & Time selector (IST).
 * Combines quick date chips, visual Calendar grid (`DatePickerWithCalendar`), visual Clock grid (`TimePickerWithClock`),
 * and Best Time slot chips while keeping a synced `datetime-local` input for accessibility.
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

      {/* Clickable Visual Calendar Date + Clock Time Pickers */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 text-xs font-bold text-slate-600">
          <span>Select date (Calendar)</span>
          <DatePickerWithCalendar
            value={datePart}
            onChange={updateDate}
            ariaLabel="Select publish date"
          />
        </div>

        <div className="space-y-1 text-xs font-bold text-slate-600">
          <span>Select time in IST</span>
          <TimePickerWithClock
            value={timePart}
            onChange={updateTime}
            ariaLabel="Select publish time"
          />
        </div>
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
