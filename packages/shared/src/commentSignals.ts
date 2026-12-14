/** Part G, Task 18: what people ask in comments, found by fixed rules (no AI). */

export type AskKind =
  | 'price'
  | 'fees'
  | 'size'
  | 'availability'
  | 'batch'
  | 'location'
  | 'catalogue'
  | 'how'
  | 'other_question';

export interface AskSignal {
  kind: AskKind;
  count: number;
  /** At most 3, each at most 80 characters, with phone numbers and @handles removed. */
  examples: string[];
}

const RULES: [Exclude<AskKind, 'other_question'>, RegExp][] = [
  ['price', /\b(price|prices|rate|rates|kitna|kitne|kitni|cost|mrp)\b/i],
  ['fees', /\b(fees?)\b/i],
  ['size', /\b(size|sizes|xs|s\/m|xl|xxl|xxxl|measurement)\b/i],
  ['availability', /\b(available|availability|stock|in stock)\b/i],
  ['batch', /\b(batch|batches|timing|timings|kab|when|start date)\b/i],
  ['location', /\b(address|location|kaha|kahan|where|branch)\b/i],
  ['catalogue', /\b(catalog|catalogue|catlog)\b/i],
  ['how', /\b(how|kaise|kese)\b/i],
];

function clean(text: string): string {
  return text
    .replace(/\+?\d[\d\s-]{7,}\d/g, '')
    .replace(/@[\w.]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** Groups comment texts into the questions people ask, most asked first. Praise with no question is ignored. */
export function findAskSignals(texts: readonly string[]): AskSignal[] {
  const out = new Map<AskKind, AskSignal>();
  const add = (kind: AskKind, text: string) => {
    const s = out.get(kind) ?? { kind, count: 0, examples: [] };
    s.count += 1;
    const ex = clean(text);
    if (ex && s.examples.length < 3 && !s.examples.includes(ex)) s.examples.push(ex);
    out.set(kind, s);
  };
  for (const raw of texts) {
    const text = String(raw || '');
    if (!text.trim()) continue;
    let matched = false;
    for (const [kind, re] of RULES) {
      if (re.test(text)) {
        add(kind, text);
        matched = true;
      }
    }
    if (!matched && text.includes('?')) add('other_question', text);
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}
