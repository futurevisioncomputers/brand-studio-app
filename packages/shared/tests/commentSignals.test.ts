import { describe, expect, it } from 'vitest';
import { findAskSignals } from '../src/commentSignals';

const kinds = (texts: string[]) => findAskSignals(texts).map((s) => s.kind);

describe('findAskSignals', () => {
  it('finds price, fees, size and availability questions', () => {
    expect(kinds(['Price kitna hai?'])).toContain('price');
    expect(kinds(['fees for python?'])).toContain('fees');
    const xl = kinds(['XL available?']);
    expect(xl).toContain('size');
    expect(xl).toContain('availability');
  });

  it('counts each kind and keeps at most 3 short examples', () => {
    const out = findAskSignals(['rate?', 'price please', 'kitne ka hai', 'price?', 'price ' + 'x'.repeat(200)]);
    const price = out.find((s) => s.kind === 'price')!;
    expect(price.count).toBe(5);
    expect(price.examples.length).toBeLessThanOrEqual(3);
    for (const e of price.examples) expect(e.length).toBeLessThanOrEqual(80);
  });

  it('removes phone numbers and @handles from examples', () => {
    const out = findAskSignals(['price? call me +91 98250 12345 @ravi_k']);
    const ex = out.find((s) => s.kind === 'price')!.examples[0];
    expect(ex).not.toMatch(/98250|@ravi/);
  });

  it('a plain question with no buying word is other_question; praise is ignored', () => {
    expect(kinds(['Is this for beginners?'])).toEqual(['other_question']);
    expect(kinds(['Beautiful 😍', 'nice'])).toEqual([]);
  });

  it('sorts by count, most asked first', () => {
    const out = findAskSignals(['batch timing?', 'price?', 'price?']);
    expect(out[0].kind).toBe('price');
  });
});
