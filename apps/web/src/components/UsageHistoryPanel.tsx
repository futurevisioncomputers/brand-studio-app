import { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  FREE_TIER_LIMITS,
  USAGE_HISTORY_COLUMNS,
  formatUsageAmount,
  freeAmountFor,
  istDayKey,
  type UsageMetricId,
  type UsageValues,
} from '@brand-studio/shared';
import { loadServerUsageHistory, type ServerUsageHistory } from '../services/cloudStore';

type View = 'days' | 'months' | 'years';

const SHORT_LABEL: Record<UsageMetricId, string> = {
  firestore_reads: 'Reads',
  firestore_writes: 'Writes',
  firestore_deletes: 'Deletes',
  server_requests: 'Server calls',
  server_cpu_seconds: 'CPU',
  server_memory_gib_seconds: 'Memory',
  hosting_bytes_sent: 'Website data sent',
  storage_bytes: 'Files stored',
};

function unitOf(id: UsageMetricId) {
  return FREE_TIER_LIMITS.find((l) => l.id === id)?.unit ?? 'count';
}

function Cell({ id, values, span }: { id: UsageMetricId; values: UsageValues; span: 'day' | 'month' | 'year' }) {
  const v = values[id];
  const free = span === 'year' ? undefined : freeAmountFor(id, span);
  const over = free !== undefined && v !== undefined && v > free;
  return (
    <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${over ? 'font-bold text-rose-700' : 'text-slate-800'}`}>
      {v === undefined ? '–' : formatUsageAmount(v, unitOf(id))}
    </td>
  );
}

function monthName(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, 1)).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function dayName(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleString('en-IN', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' });
}

/** Daily, monthly and yearly server use (owner ask, 2026-12-17). Shown under the free-limit cards. */
export default function UsageHistoryPanel() {
  const [view, setView] = useState<View>('days');
  const [month, setMonth] = useState(() => istDayKey(new Date()).slice(0, 7));
  const [data, setData] = useState<ServerUsageHistory | null>(null);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    setBusy(true);
    setErr('');
    loadServerUsageHistory(month, month.slice(0, 4))
      .then((d) => alive && setData(d))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : 'Could not load the usage history.'))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [month]);

  const rows =
    view === 'days'
      ? (data?.days ?? []).map((d) => ({ key: d.day, name: dayName(d.day), values: d.values, note: d.missing?.length ? 'Some numbers missing' : '' }))
      : (view === 'months' ? data?.months ?? [] : data?.years ?? []).map((r) => ({
          key: r.key,
          name: view === 'months' ? monthName(r.key) : r.key,
          values: r.values,
          note: `${r.daysCounted} day${r.daysCounted === 1 ? '' : 's'} recorded`,
        }));
  const span = view === 'days' ? 'day' : view === 'months' ? 'month' : 'year';

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <BarChart3 className="h-4 w-4" /> Use by day, month and year
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" className="flex rounded-xl border border-stone-300 p-0.5 text-xs font-bold">
            {(['days', 'months', 'years'] as View[]).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`rounded-lg px-3 py-1.5 ${view === v ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-stone-100'}`}
              >
                {v === 'days' ? 'Daily' : v === 'months' ? 'Monthly' : 'Yearly'}
              </button>
            ))}
          </div>
          {view !== 'years' && (
            <input
              type="month"
              value={month}
              max={istDayKey(new Date()).slice(0, 7)}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              aria-label={view === 'days' ? 'Month to show' : 'Year to show'}
              className="rounded-xl border border-stone-300 bg-white px-2 py-1.5 text-xs"
            />
          )}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        India days, recorded each night after 1 AM. Google keeps these numbers about six weeks, so the first run fills in the last
        40 days and the record grows from there. Files stored shows the highest day in a month or year; everything else is added up.
        Red means past the free amount for that day or month.
      </p>
      {data?.lastError && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Last record failed: {data.lastError}</p>
      )}
      {err && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{err}</p>}
      {busy && <p className="text-xs text-slate-500">Loading…</p>}
      {!busy && !err && rows.length === 0 && (
        <p className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-slate-700">
          Nothing recorded for this {view === 'days' ? 'month' : view === 'months' ? 'year' : 'project'} yet.
        </p>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-stone-200">
          <table className="min-w-full text-xs">
            <thead className="bg-stone-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left font-bold">{view === 'days' ? 'Day' : view === 'months' ? 'Month' : 'Year'}</th>
                {USAGE_HISTORY_COLUMNS.map((id) => (
                  <th key={id} className="whitespace-nowrap px-3 py-2 text-right font-bold">
                    {SHORT_LABEL[id]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-semibold text-slate-900">
                    {r.name}
                    {r.note && <span className="block text-[10px] font-normal text-slate-400">{r.note}</span>}
                  </th>
                  {USAGE_HISTORY_COLUMNS.map((id) => (
                    <Cell key={id} id={id} values={r.values} span={span} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
