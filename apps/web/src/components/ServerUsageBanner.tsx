import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { UsageLevel, UsageMetricStatus } from '@brand-studio/shared';
import { readServerUsageBanner } from '../services/cloudStore';
import { useStudio } from '../context/StudioContext';

/**
 * Admin-only notice on every page when a free Google limit is close or passed (owner 2026-12-15).
 * One Firestore read when the app opens; no live listener, so it costs almost nothing.
 */
export default function ServerUsageBanner() {
  const { can, firebaseReady, setActiveTab, setSettingsSection } = useStudio();
  const isAdmin = firebaseReady && can('manage_users');
  const [state, setState] = useState<{ level: UsageLevel; items: UsageMetricStatus[] } | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    readServerUsageBanner()
      .then((r) => {
        if (!alive || !r) return;
        const items = r.statuses.filter((s) => s.level === 'warn' || s.level === 'over');
        if (items.length > 0) setState({ level: r.worstLevel, items });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [isAdmin]);

  if (!isAdmin || !state || hidden) return null;
  const over = state.items.some((s) => s.level === 'over');
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3 text-sm ${
        over ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-orange-200 bg-orange-50 text-orange-950'
      }`}
    >
      <span className="inline-flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4" />
        {over ? 'Past a free Google limit: ' : 'Close to a free Google limit: '}
        {state.items.map((s) => s.label).join(', ')}
      </span>
      <span className="flex gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab('settings');
            setSettingsSection('usage');
          }}
          className="font-extrabold underline"
        >
          See usage
        </button>
        <button type="button" onClick={() => setHidden(true)} className="font-bold">
          Hide
        </button>
      </span>
    </div>
  );
}
