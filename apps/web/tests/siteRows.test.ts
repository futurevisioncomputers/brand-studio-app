import { describe, expect, it } from 'vitest';
import { mediumImportOnly } from '../src/services/siteRows';

describe('Medium row (owner 2026-12-14)', () => {
  it('a Medium "no API token" result shows as Use Medium Import, not Failed', () => {
    const err = 'Medium stopped issuing new API tokens. Paste a legacy token if you have one, or click "Medium Import" / CLI Bridge.';
    expect(mediumImportOnly('medium', { status: 'failed', error: err })).toBe(true);
    expect(mediumImportOnly('medium', { status: 'failed', error: 'Medium auth 401: bad token' })).toBe(false);
    expect(mediumImportOnly('devto', { status: 'failed', error: err })).toBe(false);
    expect(mediumImportOnly('medium', undefined)).toBe(false);
  });
});
