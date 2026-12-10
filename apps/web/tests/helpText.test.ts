import { describe, expect, it } from 'vitest';
import { HELP_TEXT } from '../src/help/helpText';

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

describe('HELP_TEXT dictionary', () => {
  it('every entry has what/when plain-English copy and stays within 40 words total', () => {
    for (const [id, entry] of Object.entries(HELP_TEXT)) {
      expect(entry.title.trim().length, `${id} title`).toBeGreaterThan(0);
      expect(entry.what.trim().length, `${id} what`).toBeGreaterThan(0);
      expect(entry.when.trim().length, `${id} when`).toBeGreaterThan(0);

      const combined = [
        entry.what,
        entry.when,
        'next' in entry ? entry.next : '',
        'undo' in entry ? entry.undo : '',
      ]
        .filter(Boolean)
        .join(' ');
      expect(wordCount(combined), `${id} total words (${combined})`).toBeLessThanOrEqual(40);
      if ('placeholder' in entry && entry.placeholder !== undefined) {
        expect(entry.placeholder.trim().length, `${id} placeholder`).toBeGreaterThan(0);
      }
    }
  });
});
