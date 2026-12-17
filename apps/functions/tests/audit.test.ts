import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory stand-ins for Firestore and Auth, enough for the activity log writer.
const store = new Map<string, Record<string, unknown>>();
let autoId = 0;
function docRef(path: string) {
  return {
    path,
    async get() {
      const d = store.get(path);
      return { exists: !!d, data: () => d };
    },
    async set(data: Record<string, unknown>) {
      store.set(path, { ...data });
    },
    async create(data: Record<string, unknown>) {
      if (store.has(path)) throw Object.assign(new Error('exists'), { code: 6 });
      store.set(path, { ...data });
    },
  };
}
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    doc: (p: string) => docRef(p),
    collection: (c: string) => ({
      doc: (id: string) => docRef(`${c}/${id}`),
      add: async (data: Record<string, unknown>) => {
        const p = `${c}/auto${++autoId}`;
        store.set(p, { ...data });
        return docRef(p);
      },
    }),
    runTransaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        get: (ref: { get: () => unknown }) => ref.get(),
        set: (ref: { path: string }, data: Record<string, unknown>) => store.set(ref.path, { ...data }),
      }),
  }),
  Timestamp: { fromMillis: (ms: number) => ({ ms }) },
}));
const tokens: Record<string, { uid: string; email?: string; auth_time?: number; firebase?: { sign_in_provider: string } }> = {
  good: { uid: 'u1abcdefghijklmnopqrstuv', email: 'owner@futurevision.in', auth_time: 1000, firebase: { sign_in_provider: 'password' } },
};
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async (t: string) => {
      if (tokens[t]) return tokens[t];
      throw new Error('bad token');
    },
    getUser: async (uid: string) => ({ uid, email: uid === 'u1abcdefghijklmnopqrstuv' ? 'owner@futurevision.in' : undefined }),
  }),
}));

const audit = await import('../src/audit');
const { actorFromEvent } = await import('../src/auditTriggers');

function logs() {
  return [...store.entries()].filter(([k]) => k.startsWith('auditLogs/')).map(([, v]) => v as Record<string, unknown>);
}

function fakeRes() {
  const calls: string[] = [];
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(b: unknown) {
      res.body = b;
      return res.end(JSON.stringify(b));
    },
    end(..._a: unknown[]) {
      calls.push(`end:${logs().length}`);
      return res;
    },
  };
  return { res, calls };
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit Chrome/120.0 Safari/537.36';

beforeEach(() => {
  store.clear();
});

describe('API calls', () => {
  it('logs a catalog action with who, where and safe details, before the answer goes out', async () => {
    const handler = audit.withAudit('socialApi', async (_req: unknown, res: ReturnType<typeof fakeRes>['res']) => {
      res.status(200).json({ ok: true });
    });
    const { res, calls } = fakeRes();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer good', 'x-forwarded-for': '49.36.1.2, 10.0.0.1', 'user-agent': UA },
        body: { action: 'publish-now', brandId: 'fv', postId: 'p1', instagramCaption: 'secret caption', accessToken: 'tok' },
      },
      res,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual(['end:1']);
    const [e] = logs();
    expect(e).toMatchObject({
      event: 'publish.post_now',
      category: 'publish',
      result: 'ok',
      actorKind: 'user',
      actorEmail: 'owner@futurevision.in',
      brandId: 'fv',
      ip: '49.36.1.2',
      source: 'api',
    });
    expect(e.details).toMatchObject({ postId: 'p1', api: 'socialApi', action: 'publish-now', httpStatus: 200 });
    expect(JSON.stringify(e)).not.toContain('secret caption');
    expect(JSON.stringify(e)).not.toContain('"tok"');
    expect(e.expireAt).toBeDefined();
  });

  it('logs refused requests, including a wrong PC key, and skips everyday calls', async () => {
    const refuse = audit.withAudit('brandApi', async (_req: unknown, res: ReturnType<typeof fakeRes>['res']) => {
      res.status(401).json({ ok: false, error: 'PC writer token is not valid.' });
    });
    await refuse({ method: 'POST', headers: { 'x-brand-bridge-token': 'wrong' }, body: { action: 'pc-jobs-next' } }, fakeRes().res);
    const quiet = audit.withAudit('brandApi', async (_req: unknown, res: ReturnType<typeof fakeRes>['res']) => {
      res.status(200).json({ ok: true });
    });
    await quiet({ method: 'POST', headers: { 'x-brand-bridge-token': 'ok' }, body: { action: 'pc-jobs-next' } }, fakeRes().res);
    await new Promise((r) => setTimeout(r, 0));
    const all = logs();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ event: 'access.pc_key_rejected', result: 'denied', actorKind: 'pc_bridge', error: 'PC writer token is not valid.' });
  });

  it('records the error when a step fails', async () => {
    const fail = audit.withAudit('brandApi', async (_req: unknown, res: ReturnType<typeof fakeRes>['res']) => {
      res.status(500).json({ ok: false, error: 'Website said no' });
    });
    await fail({ method: 'POST', headers: {}, body: { action: 'publish-article', articleId: 'a1' } }, fakeRes().res);
    await new Promise((r) => setTimeout(r, 0));
    expect(logs()[0]).toMatchObject({ event: 'publish.article_to_website', result: 'failed', error: 'Website said no', actorKind: 'anonymous' });
  });
});

describe('sign-ins', () => {
  it('logs one entry per sign-in, however often the page reloads', async () => {
    store.set('users/u1abcdefghijklmnopqrstuv', { status: 'active' });
    const req = { headers: { authorization: 'Bearer good', 'user-agent': UA, 'x-forwarded-for': '49.36.1.2' }, body: {} };
    const a = await audit.handleSignInAuditAction('record-sign-in', req);
    const b = await audit.handleSignInAuditAction('record-sign-in', req);
    expect(a?.body).toMatchObject({ logged: true });
    expect(b?.body).toMatchObject({ logged: false });
    expect(logs()).toHaveLength(1);
    expect(logs()[0]).toMatchObject({ event: 'auth.sign_in', label: 'Signed in', result: 'ok' });
    expect((logs()[0].details as Record<string, unknown>).device).toBe('Chrome on Windows');
  });

  it('warns when a team member signs in from a new device', async () => {
    store.set('users/u1abcdefghijklmnopqrstuv', { status: 'active' });
    const sent: string[] = [];
    audit.setSecurityAlertSender(async (a) => {
      sent.push(a.subject);
      return 1;
    });
    await audit.handleSignInAuditAction('record-sign-in', { headers: { authorization: 'Bearer good', 'user-agent': UA }, body: {} });
    tokens.good.auth_time = 2000;
    await audit.handleSignInAuditAction('record-sign-in', {
      headers: { authorization: 'Bearer good', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile Safari/604.1' },
      body: {},
    });
    tokens.good.auth_time = 1000;
    expect(logs().map((e) => e.event).sort()).toEqual(['auth.sign_in', 'auth.sign_in_new_device']);
    expect(sent).toEqual(['Brand Studio security warning: Signed in from a new device']);
  });

  it('records failed sign-ins with a masked email and warns at five in 15 minutes', async () => {
    const sent: string[] = [];
    audit.setSecurityAlertSender(async (a) => {
      sent.push(a.lines[0]);
      return 1;
    });
    for (let i = 0; i < 6; i++) {
      await audit.handleSignInAuditAction('record-sign-in-failure', {
        headers: { 'x-forwarded-for': '1.2.3.4', 'user-agent': UA },
        body: { email: 'Sanjay@Gmail.com', code: 'auth/wrong-password', method: 'password', password: 'never-stored' },
      });
    }
    const all = logs();
    expect(all).toHaveLength(6);
    expect(all[0]).toMatchObject({ event: 'auth.sign_in_failed', actorLabel: 's****y@gmail.com' });
    expect(JSON.stringify(all)).not.toContain('never-stored');
    expect(JSON.stringify(all)).not.toContain('sanjay@gmail.com');
    expect(sent).toEqual(['Five or more wrong sign-ins for one account in 15 minutes.']);
  });

  it('ignores other actions', async () => {
    expect(await audit.handleSignInAuditAction('usage-report', { headers: {} })).toBeNull();
  });
});

describe('helpers', () => {
  it('reads the address and device from headers', () => {
    expect(audit.requestMeta({ 'x-forwarded-for': 'not an ip', 'user-agent': UA }, '9.9.9.9')).toMatchObject({ userAgent: UA });
    expect(audit.requestMeta({}, '9.9.9.9').ip).toBe('9.9.9.9');
  });
  it('keeps only safe request fields', () => {
    const d = audit.pickBodyDetails('upsert-user', { email: 'new@x.in', role: 'poster', password: 'p', displayName: 'N' });
    expect(d).toEqual({ role: 'poster', member: 'new@x.in' });
  });
  it('caps noisy entries per server copy', () => {
    const now = 3600_000 * 5;
    let allowed = 0;
    for (let i = 0; i < 50; i++) if (audit.allowNoisy('test-key', 40, now)) allowed++;
    expect(allowed).toBe(40);
    expect(audit.allowNoisy('test-key', 40, now + 3600_000)).toBe(true);
  });
  it('attributes unknown+empty authId triggers to Server instead of Unknown anonymous', async () => {
    expect(await actorFromEvent('unknown', undefined, 'The PC (through the server)')).toEqual({
      actor: { actorKind: 'server', actorLabel: 'The PC (through the server)' },
      byServer: true,
    });
    expect(await actorFromEvent('unknown', 'u1abcdefghijklmnopqrstuv')).toEqual({
      actor: { actorKind: 'user', actorUid: 'u1abcdefghijklmnopqrstuv', actorEmail: 'owner@futurevision.in' },
      byServer: false,
    });
    expect(await actorFromEvent('api_key', undefined)).toEqual({
      actor: { actorKind: 'anonymous', actorLabel: 'App key without sign-in' },
      byServer: false,
    });
  });
});
