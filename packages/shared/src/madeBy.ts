/**
 * Owner 2026-12-14: every post and article shows when it was made and which tool made it (Claude, Codex, Gemini,
 * the plugin pack, or by hand). Items saved before the tool was recorded say what can be told from who saved them.
 */
export type MadeByTool = 'claude' | 'codex' | 'gemini' | 'plugin_pack' | 'manual';

const TOOL_LABELS: Record<MadeByTool, string> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
  plugin_pack: 'Plugin pack',
  manual: 'Written by hand',
};

/** A tool name sent by the PC, kept only when it is one we know. */
export function cleanMadeByTool(value: unknown): MadeByTool | undefined {
  const v = String(value ?? '').trim().toLowerCase();
  return (Object.keys(TOOL_LABELS) as MadeByTool[]).find((t) => t === v);
}

export function madeByLabel(item: { generatedBy?: MadeByTool; createdBy: string; packId?: string }): string {
  if (item.generatedBy && TOOL_LABELS[item.generatedBy]) return TOOL_LABELS[item.generatedBy];
  if (item.createdBy.startsWith('scheduler-')) return 'Old cloud writer';
  if (item.createdBy === 'local-daily-writer') return 'PC writer (tool not recorded)';
  if (item.packId) return 'Plugin pack';
  return 'Not recorded';
}

/** "14 Dec 2026, 2:14 pm IST". */
export function madeOnLabel(iso: string | undefined): string {
  const ms = Date.parse(String(iso || ''));
  if (!Number.isFinite(ms)) return 'date not recorded';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')} ${get('dayPeriod').toLowerCase()} IST`;
}
