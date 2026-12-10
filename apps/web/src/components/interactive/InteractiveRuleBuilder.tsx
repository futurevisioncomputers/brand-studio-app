import { useState } from 'react';
import type { ChecklistItem } from '@brand-studio/shared';
import { AlertCircle, AlertTriangle, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { HELP_TEXT } from '../../help/helpText';
import { InfoTip } from '../ui/InfoTip';

interface InteractiveRuleBuilderProps {
  title: string;
  items: ChecklistItem[];
  idPrefix: string;
  presets?: { label: string; severity: 'hard' | 'soft' }[];
  onChange: (next: ChecklistItem[]) => void;
}

export function InteractiveRuleBuilder({
  title,
  items,
  idPrefix,
  presets = [],
  onChange,
}: InteractiveRuleBuilderProps) {
  const [draftText, setDraftText] = useState('');
  const [draftSeverity, setDraftSeverity] = useState<'hard' | 'soft'>('hard');

  function addItem(text: string, severity: 'hard' | 'soft') {
    const clean = text.trim();
    if (!clean) return;
    const next: ChecklistItem = {
      id: `${idPrefix}-${Date.now().toString(36)}-${items.length + 1}`,
      severity,
      text: clean,
    };
    onChange([...items, next]);
    setDraftText('');
  }

  function toggleSeverity(id: string) {
    onChange(
      items.map((item) =>
        item.id === id ? { ...item, severity: item.severity === 'hard' ? 'soft' : 'hard' } : item,
      ),
    );
  }

  function updateText(id: string, text: string) {
    onChange(items.map((item) => (item.id === id ? { ...item, text } : item)));
  }

  function removeItem(id: string) {
    onChange(items.filter((item) => item.id !== id));
  }

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1">
          <p className="text-sm font-bold text-slate-900">{title}</p>
          <InfoTip helpId="brand.ruleBuilder" label={title} />
        </span>
        <span className="text-xs text-slate-500">Click severity badge to switch rule strictness</span>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50 px-4 py-3 text-xs text-slate-500">
          No manual checklist items yet. Add one below or pick a quick preset.
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const isHard = item.severity === 'hard';
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-2.5"
              >
                <button
                  type="button"
                  onClick={() => toggleSeverity(item.id)}
                  title={
                    isHard
                      ? 'Blocks submission until checked. Click to change to Advisory.'
                      : 'Shows warning only (does not block). Click to change to Blocking.'
                  }
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                    isHard
                      ? 'border-rose-200 bg-rose-100 text-rose-800 hover:bg-rose-200'
                      : 'border-amber-200 bg-amber-100 text-amber-900 hover:bg-amber-200'
                  }`}
                >
                  {isHard ? <AlertCircle className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                  {isHard ? 'Must fix' : 'Tip'}
                </button>
                <input
                  value={item.text}
                  onChange={(e) => updateText(item.id, e.target.value)}
                  placeholder={HELP_TEXT['brand.ruleBuilder'].placeholder}
                  className="min-w-48 flex-1 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
                />
                <button
                  type="button"
                  aria-label={`Remove rule ${item.text}`}
                  onClick={() => removeItem(item.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setDraftSeverity('hard')}
            className={`rounded-lg px-2.5 py-1.5 font-bold transition ${
              draftSeverity === 'hard' ? 'bg-rose-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Blocks
          </button>
          <button
            type="button"
            onClick={() => setDraftSeverity('soft')}
            className={`rounded-lg px-2.5 py-1.5 font-bold transition ${
              draftSeverity === 'soft' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Advisory
          </button>
        </div>
        <input
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addItem(draftText, draftSeverity);
            }
          }}
          placeholder={HELP_TEXT['brand.ruleBuilder'].placeholder}
          className="min-w-52 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
        />
        <button
          type="button"
          onClick={() => addItem(draftText, draftSeverity)}
          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" /> Add Rule
        </button>
      </div>

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400">
            <ShieldAlert className="h-3.5 w-3.5" /> Quick presets:
          </span>
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => addItem(p.label, p.severity)}
              className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-900"
            >
              + {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
