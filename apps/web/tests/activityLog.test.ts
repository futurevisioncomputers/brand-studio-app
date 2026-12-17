import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { wheres: unknown[][]; after?: unknown; limit?: number }[] = [];
let docs: Array<{ id: string; data: () => Record<string, unknown> }> = [];

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ path }),
  where: (...a: unknown[]) => ({ kind: 'where', a }),
  orderBy: (...a: unknown[]) => ({ kind: 'orderBy', a }),
  startAfter: (v: unknown) => ({ kind: 'startAfter', v }),
  limit: (n: number) => ({ kind: 'limit', n }),
  query: (_c: unknown, ...cs: Array<{ kind: string; a?: unknown[]; v?: unknown; n?: number }>) => {
    calls.push({
      wheres: cs.filter((c) => c.kind === 'where').map((c) => c.a as unknown[]),
      after: cs.find((c) => c.kind === 'startAfter')?.v,
      limit: cs.find((c) => c.kind === 'limit')?.n,
    });
    return {};
  },
  getDocs: async () => ({ docs }),
}));
vi.mock('../src/firebase', () => ({ getFirebaseClients: () => ({ db: {} }), functionsBaseUrl: '' }));

import {
  ACTIVITY_PAGE_SIZE,
  authErrorCode,
  isRealSignInFailure,
  loadActivityPage,
  loadAllActivityForDownload,
  recordSignInFailure,
} from '../src/services/activityLog';

function entry(i: number, extra: Record<string, unknown> = {}) {
  return {
    id: `e${i}`,
    data: () => ({ at: new Date(1_000_000 - i).toISOString(), atMs: 1_000_000 - i, category: 'content', event: 'post.created', label: 'Post created', result: 'ok', actorKind: 'user', source: 'trigger', ...extra }),
  };
}

describe('activity log page', () => {
  beforeEach(() => {
    calls.length = 0;
    docs = [];
  });

  it('asks the database for one filter, newest first, 50 at a time', async () => {
    docs = [entry(1)];
    await loadActivityPage({ category: 'auth', result: 'failed', brandId: 'fv' });
    expect(calls[0].wheres).toEqual([['category', '==', 'auth']]);
    expect(calls[0].limit).toBe(ACTIVITY_PAGE_SIZE);
    await loadActivityPage({ brandId: 'fv' }, 123);
    expect(calls[1].wheres).toEqual([['brandId', '==', 'fv']]);
    expect(calls[1].after).toBe(123);
  });

  it('applies the other filters and the search to the loaded page', async () => {
    docs = [entry(1, { result: 'failed', actorEmail: 'ravi@example.com' }), entry(2, { result: 'ok' }), entry(3, { result: 'failed' })];
    const page = await loadActivityPage({ category: 'content', result: 'failed', text: 'ravi' });
    expect(page.entries.map((e) => e.id)).toEqual(['e1']);
    expect(page.nextAfter).toBeUndefined();
  });

  it('offers older entries only when a full page came back', async () => {
    docs = Array.from({ length: ACTIVITY_PAGE_SIZE }, (_, i) => entry(i));
    const page = await loadActivityPage({});
    expect(page.nextAfter).toBe(1_000_000 - (ACTIVITY_PAGE_SIZE - 1));
  });

  it('reuses loaded entries and pages forward when downloading the log file', async () => {
    docs = [entry(50)];
    const out = await loadAllActivityForDownload({}, { entries: [entry(1).data() as never], nextAfter: 999 });
    expect(calls).toHaveLength(1);
    expect(calls[0].after).toBe(999);
    expect(out.entries).toHaveLength(2);
    expect(out.truncated).toBe(false);
  });
});

describe('sign-in records', () => {
  it('reads the Firebase error code and ignores a closed Google window', () => {
    expect(authErrorCode({ code: 'auth/invalid-credential' })).toBe('auth/invalid-credential');
    expect(authErrorCode(new Error('x'))).toBe('');
    expect(isRealSignInFailure('auth/popup-closed-by-user')).toBe(false);
    expect(isRealSignInFailure('auth/invalid-credential')).toBe(true);
  });

  it('never throws, so a logging problem cannot block signing in', async () => {
    await expect(recordSignInFailure('a@b.co', 'auth/invalid-credential', 'password')).resolves.toBeUndefined();
  });
});
