import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKSPACE_WINDOW_DAYS,
  resolveWorkspaceBrandScope,
  workspaceWindowStartIso,
} from '../src/services/cloudStore';

describe('Workspace read guard helpers', () => {
  it('bounds live list reads to the active brand when one is selected', () => {
    expect(resolveWorkspaceBrandScope({ isGlobal: true, scopedBrandIds: [] }, 'futurevision')).toEqual({
      empty: false,
      brandIds: ['futurevision'],
      singleBrandId: 'futurevision',
    });
    expect(resolveWorkspaceBrandScope({ isGlobal: true, scopedBrandIds: [] }, 'all')).toEqual({
      empty: false,
      brandIds: null,
      singleBrandId: null,
    });
    expect(
      resolveWorkspaceBrandScope({ isGlobal: false, scopedBrandIds: ['akruti-sarees', 'shaurya-creation'] }, 'shaurya-creation'),
    ).toEqual({
      empty: false,
      brandIds: ['shaurya-creation'],
      singleBrandId: 'shaurya-creation',
    });
    // Disallowed activeBrandId falls back to permitted scoped brands.
    expect(
      resolveWorkspaceBrandScope({ isGlobal: false, scopedBrandIds: ['akruti-sarees'] }, 'futurevision'),
    ).toEqual({
      empty: false,
      brandIds: ['akruti-sarees'],
      singleBrandId: null,
    });
    expect(resolveWorkspaceBrandScope({ isGlobal: false, scopedBrandIds: [] }, 'futurevision')).toEqual({
      empty: true,
      brandIds: [],
      singleBrandId: null,
    });
  });

  it('computes a 60-day ISO cutoff by default', () => {
    expect(DEFAULT_WORKSPACE_WINDOW_DAYS).toBe(60);
    const now = new Date('2026-12-16T00:00:00.000Z');
    expect(workspaceWindowStartIso(60, now)).toBe('2026-10-17T00:00:00.000Z');
  });
});
