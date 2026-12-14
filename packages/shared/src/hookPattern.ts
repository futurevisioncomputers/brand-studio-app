/** Hook-pattern labels by fixed rules (no AI). Used by the idea board (Task 15) and the learning report (Task 19). */
export type HookPattern =
  | 'question'
  | 'number_list'
  | 'mistake'
  | 'pov'
  | 'before_after'
  | 'secret'
  | 'challenge'
  | 'how_to'
  | 'statement';

const RULES: [HookPattern, RegExp][] = [
  ['pov', /^\s*pov\b/i],
  ['mistake', /\b(mistake|mistakes|wrong|galti|stop doing|don't|dont|never do)\b/i],
  ['number_list', /^\s*\d+\b|\b\d+\s+(ways|tips|tools|things|steps|shortcuts|mistakes|projects|skills)\b/i],
  ['before_after', /\b(before|after|vs\.?)\b/i],
  ['secret', /\b(nobody|no one|secret|no one tells)\b/i],
  ['challenge', /\b(try this|can you|challenge|guess|predict)\b/i],
  ['how_to', /^\s*how (to|i)\b/i],
];

/** Labels a hook line (a caption's first line). The first matching rule wins; a line ending in "?" is a question. */
export function hookPatternOf(line: string): HookPattern {
  const text = String(line || '').split('\n')[0];
  for (const [pattern, re] of RULES) if (re.test(text)) return pattern;
  return text.trim().endsWith('?') ? 'question' : 'statement';
}
