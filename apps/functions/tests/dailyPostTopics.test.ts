import { describe, expect, it, vi } from 'vitest';
import { SEED_BRANDS, type BrandProfile } from '@brand-studio/shared';
import { buildDailyScheduledPost, isSafeDomainNewsHeadline } from '../src/googleWorkspace';

describe('Practical daily topic priority & Reels format', () => {
  it('picks unused curated dailyPostTopics instead of random RSS news and sets reel format for Reels-first brands', async () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision') as BrandProfile;
    const f = vi.fn(async () => {
      throw new Error('RSS fetch should not run while curated practical topics remain unused');
    });
    const out = await buildDailyScheduledPost(fv, [], {
      nowIso: '2026-12-16T03:00:00Z',
      fetch: f as never,
    });
    expect(f).not.toHaveBeenCalled();
    expect(out.designRequest?.format).toBe('reel');
    expect(out.designRequest?.topic).toBe(fv.dailyPostTopics![0]);
    expect(out.designRequest?.promptBrief).toContain('natural spoken Hindi (hi-IN) voiceover');
  });

  it('rejects stock/IPO/lockup finance noise from RSS domain news', () => {
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit') as BrandProfile;
    expect(isSafeDomainNewsHeadline(nerdit, 'Anthropic Shares Drop on Lockup Jitters New OpenAI Model')).toBe(false);
    expect(isSafeDomainNewsHeadline(nerdit, 'OpenAI Valuation Rises Ahead of Possible IPO')).toBe(false);
    expect(isSafeDomainNewsHeadline(nerdit, 'FastAPI Releases New Async Validation Update for Python Developers')).toBe(true);
  });
});
