import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Gauge, Mail, RefreshCw } from 'lucide-react';
import { formatUsageAmount, type UsageAlertRecipient, type UsageLevel, type UsageMetricStatus } from '@brand-studio/shared';
import {
  checkServerUsageNow,
  loadServerUsage,
  saveServerUsageRecipients,
  type ServerUsageReport,
} from '../services/cloudStore';
import { useStudio } from '../context/StudioContext';
import UsageHistoryPanel from './UsageHistoryPanel';

const LEVEL_STYLE: Record<UsageLevel, { text: string; bar: string; chip: string }> = {
  ok: { text: 'Fine', bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  watch: { text: 'Watch', bar: 'bg-amber-400', chip: 'bg-amber-50 text-amber-900 border-amber-200' },
  warn: { text: 'Close to limit', bar: 'bg-orange-500', chip: 'bg-orange-50 text-orange-900 border-orange-200' },
  over: { text: 'Past free limit', bar: 'bg-rose-600', chip: 'bg-rose-50 text-rose-800 border-rose-200' },
  unknown: { text: 'No data', bar: 'bg-stone-300', chip: 'bg-stone-50 text-slate-600 border-stone-200' },
};

function UsageRow({ s }: { s: UsageMetricStatus }) {
  const style = LEVEL_STYLE[s.level];
  const pct = Math.min(100, Math.max(0, s.percent ?? 0));
  const per = s.period === 'day' ? 'today' : 'this month';
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-extrabold text-slate-900">{s.label}</p>
        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${style.chip}`}>
          {style.text}
          {s.byPace ? ' (at this pace)' : ''}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
        <div className={`h-2 ${style.bar}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-slate-700">
        {formatUsageAmount(s.used, s.unit)} {per} of {s.limit === 0 ? 'no free amount' : `${formatUsageAmount(s.limit, s.unit)} free`}
        {s.percent !== undefined && s.limit > 0 ? ` (${Math.round(s.percent)}%)` : ''}
        {s.projected !== undefined ? `. Heading for about ${formatUsageAmount(s.projected, s.unit)}.` : '.'}
      </p>
      {s.note && <p className="text-xs font-semibold text-amber-900">{s.note}</p>}
      {(s.level === 'watch' || s.level === 'warn' || s.level === 'over') && (
        <p className="text-xs text-slate-600">
          <span className="font-bold">What to do: </span>
          {s.suggestion}
        </p>
      )}
      <p className="text-[11px] text-slate-400">{s.source}</p>
    </div>
  );
}

export default function ServerUsagePanel() {
  const { showToast } = useStudio();
  const [report, setReport] = useState<ServerUsageReport | null>(null);
  const [recipients, setRecipients] = useState<UsageAlertRecipient[]>([]);
  const [recipientsSaved, setRecipientsSaved] = useState(false);
  const [brands, setBrands] = useState<Array<{ id: string; name: string }>>([]);
  const [busy, setBusy] = useState<'load' | 'check' | 'save' | null>('load');
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    loadServerUsage()
      .then((r) => {
        if (!alive) return;
        setReport(r.report);
        setRecipients(r.recipients);
        setRecipientsSaved(r.recipientsSaved);
        setBrands(r.brands);
      })
      .catch((e) => alive && setErr(e instanceof Error ? e.message : 'Could not load the usage report.'))
      .finally(() => alive && setBusy(null));
    return () => {
      alive = false;
    };
  }, []);

  async function handleCheckNow() {
    setBusy('check');
    setErr('');
    try {
      const out = await checkServerUsageNow();
      setReport(out.report);
      showToast({
        message:
          out.alerted.length > 0
            ? `Checked. ${out.alerted.length} limit(s) need attention; ${out.mailsSent} alert mail(s) sent.`
            : 'Checked. Nothing new to alert about.',
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Usage check failed.');
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveRecipients() {
    setBusy('save');
    setErr('');
    try {
      const out = await saveServerUsageRecipients(recipients);
      setRecipients(out.recipients);
      setRecipientsSaved(true);
      showToast({ message: 'Alert mailboxes saved.' });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save the alert mailboxes.');
    } finally {
      setBusy(null);
    }
  }

  const worst = report ? LEVEL_STYLE[report.worstLevel] : null;
  const checked = report?.checkedAt
    ? new Date(report.checkedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
    : '';

  return (
    <div className="max-w-3xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
            <Gauge className="h-5 w-5" /> Server usage &amp; free limits
          </h2>
          <p className="text-xs text-slate-500">
            Google's free amounts for this project. Checked every 6 hours; Admins get an alert here and by mail before a limit is
            passed. Database limits reset at midnight US Pacific time (about 1:30 PM IST).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCheckNow()}
          disabled={busy !== null}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${busy === 'check' ? 'animate-spin' : ''}`} />
          {busy === 'check' ? 'Checking…' : 'Check now'}
        </button>
      </div>

      {err && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">{err}</p>}

      {busy === 'load' && <p className="text-sm text-slate-500">Loading usage…</p>}

      {!report && busy !== 'load' && (
        <p className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-700">
          No usage check has run yet. Press Check now, or wait for the next scheduler run.
        </p>
      )}

      {report && worst && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-sm ${worst.chip}`}>
          <span className="inline-flex items-center gap-2 font-bold">
            {report.worstLevel === 'ok' || report.worstLevel === 'watch' ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <AlertTriangle className="h-4 w-4" />
            )}
            {report.worstLevel === 'ok'
              ? 'Everything is inside the free limits.'
              : report.worstLevel === 'watch'
                ? 'Inside the free limits; one or more is past 60%.'
                : report.worstLevel === 'unknown'
                  ? 'Google gave no usage numbers yet.'
                  : 'One or more limits needs attention.'}
          </span>
          <span className="text-xs">Last checked {checked}</span>
        </div>
      )}

      {report?.lastAlert && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-950 space-y-1">
          <p className="font-extrabold">
            Last alert,{' '}
            {new Date(report.lastAlert.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}
          </p>
          {report.lastAlert.lines.slice(0, 6).map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}

      {report && (
        <div className="grid gap-3 sm:grid-cols-2">
          {report.statuses.map((s) => (
            <UsageRow key={s.id} s={s} />
          ))}
        </div>
      )}

      <UsageHistoryPanel />

      {report?.storageLocation && (
        <p className="text-xs text-slate-500">
          Storage bucket {report.storageBucket || ''} is in {report.storageLocation}
          {report.storageBucketFree === false ? ', outside the free US regions.' : '.'}
        </p>
      )}

      <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
        <p className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <Mail className="h-4 w-4" /> Alert mailboxes
        </p>
        <p className="text-xs text-slate-600">
          Each alert goes from the chosen brand's own mail setup (Reports &amp; Alerts tab).
          {!recipientsSaved && recipients.length > 0 ? ' These are the defaults; press Save to keep them.' : ''}
        </p>
        {recipients.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              value={r.email}
              onChange={(e) => setRecipients((prev) => prev.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))}
              placeholder="name@example.com"
              aria-label="Alert email"
              className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={r.brandId}
              onChange={(e) => setRecipients((prev) => prev.map((x, j) => (j === i ? { ...x, brandId: e.target.value } : x)))}
              aria-label="Send from brand mailbox"
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Send from…</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setRecipients((prev) => prev.filter((_, j) => j !== i))}
              className="rounded-xl px-2 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
            >
              Remove
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRecipients((prev) => [...prev, { email: '', brandId: brands[0]?.id || '' }])}
            disabled={recipients.length >= 10}
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
          >
            Add mailbox
          </button>
          <button
            type="button"
            onClick={() => void handleSaveRecipients()}
            disabled={busy !== null}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy === 'save' ? 'Saving…' : 'Save mailboxes'}
          </button>
        </div>
      </div>
    </div>
  );
}
