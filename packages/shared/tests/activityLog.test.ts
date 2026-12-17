import { describe, expect, it } from 'vitest';
import {
  AUDITED_API_ACTIONS,
  auditCatalogItem,
  auditEntriesToCsv,
  auditEntryMatches,
  auditLogFilename,
  bridgeActivityDraft,
  bumpWindowCounter,
  changedFields,
  cleanAuditError,
  cleanBridgeActivity,
  cleanSignInFailureCode,
  counterJustCrossed,
  detectArticleChanges,
  detectDesignRequestChanges,
  detectPcJobChanges,
  detectPostChanges,
  detectUserChanges,
  detectWaAccountChanges,
  deviceLabel,
  formatIst,
  maskEmail,
  maskPhone,
  redactSecrets,
  sanitizeAuditDetails,
  type AuditEntry,
} from '../src';

describe('keeping secrets out', () => {
  it('hides tokens, keys and query strings', () => {
    const s = redactSecrets(
      'Bearer abc.def.ghi failed at https://x.example.com/api?token=SECRET123 with eyJhbGciOiJI.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4 and key=supersecretvalue',
    );
    expect(s).not.toContain('SECRET123');
    expect(s).not.toContain('supersecretvalue');
    expect(s).not.toContain('eyJhbGciOiJI');
    expect(s).toContain('https://x.example.com/api?…');
    expect(s).toContain('Bearer [hidden]');
  });

  it('hides long hex and base64 strings and picture data', () => {
    expect(redactSecrets('id a3f9c2e1b0d4a3f9c2e1b0d4a3f9c2e1ff done')).toBe('id [hidden] done');
    expect(redactSecrets('img data:image/png;base64,iVBORw0KGgo=')).toBe('img [hidden data]');
  });

  it('masks emails and phone numbers but leaves dates and short numbers', () => {
    expect(redactSecrets('mail sanjay@gmail.com now')).toBe('mail s****y@gmail.com now');
    expect(redactSecrets('call +91 98765 43210')).toBe('call +91******10');
    expect(redactSecrets('on 2026-12-16 status 403')).toBe('on 2026-12-16 status 403');
  });

  it('masks emails and phones', () => {
    expect(maskEmail('ab@x.in')).toBe('a*@x.in');
    expect(maskEmail('report@futurevisioncomputers.com')).toBe('r****t@futurevisioncomputers.com');
    expect(maskPhone('+919876543210')).toBe('+91******10');
    expect(maskPhone('9876543210')).toBe('******10');
  });

  it('keeps only allowed detail keys, cleaned and short', () => {
    const d = sanitizeAuditDetails({
      postId: 'p1',
      platforms: ['instagram', 'facebook'],
      password: 'hunter2',
      token: 'abc',
      instagramCaption: 'my caption',
      title: 'x'.repeat(300),
      email: 'someone@gmail.com',
      member: 'Team@Nerdit.in',
      linkedNumber: '+91 98765 43210',
      count: 3.14159,
      auto: true,
    });
    expect(d).toMatchObject({ postId: 'p1', platforms: 'instagram, facebook', email: 's*****e@gmail.com', member: 'team@nerdit.in', count: 3.14, auto: true });
    expect(d?.linkedNumber).toBe('+91******10');
    expect(String(d?.title).length).toBeLessThanOrEqual(120);
    expect(d).not.toHaveProperty('password');
    expect(d).not.toHaveProperty('token');
    expect(d).not.toHaveProperty('instagramCaption');
    expect(sanitizeAuditDetails({ nothing: 1 })).toBeUndefined();
  });

  it('cleans error text', () => {
    expect(cleanAuditError(new Error('Bad\nthing happened'))).toBe('Bad thing happened');
    expect(cleanAuditError('')).toBeUndefined();
    expect(cleanAuditError('x'.repeat(500))!.length).toBeLessThanOrEqual(200);
  });
});

describe('API catalog', () => {
  it('covers the steps the owner named and leaves out polling and trigger-covered saves', () => {
    for (const a of ['publish-now', 'approve-post', 'publish-article', 'wa-scanner-start', 'wa-send-reply', 'upsert-user', 'create-bridge-token', 'backup-drive', 'bridge-writer-failed']) {
      expect(auditCatalogItem(a), a).toBeDefined();
    }
    for (const a of ['bridge-heartbeat', 'pc-jobs-next', 'pc-job-done', 'bridge-save-post', 'bridge-save-article', 'bridge-attach-cover', 'usage-report', 'toString']) {
      expect(auditCatalogItem(a), a).toBeUndefined();
    }
    const events = Object.values(AUDITED_API_ACTIONS).map((i) => i.event);
    expect(new Set(events).size).toBe(events.length);
  });
});

describe('post changes', () => {
  const base = { brandId: 'fv', title: 'Diwali offer', status: 'pending', platforms: ['instagram'], instagramCaption: 'hello' };
  it('records creation without the caption', () => {
    const [d] = detectPostChanges('p1', undefined, base, { byServer: false });
    expect(d.event).toBe('post.created');
    expect(JSON.stringify(d.details)).not.toContain('hello');
  });
  it('records publishing results with failed platforms', () => {
    const out = detectPostChanges(
      'p1',
      { ...base, status: 'posting' },
      { ...base, status: 'partial', errorAlert: 'Facebook said token=abcdefghijk expired', results: { instagram: { status: 'posted' }, facebook: { status: 'failed' } } },
      { byServer: true },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ event: 'post.partial', category: 'publish', result: 'failed' });
    expect(out[0].details?.reason).toBe('failed on facebook');
    expect(out[0].error).not.toContain('abcdefghijk');
  });
  it('records a person editing a post by field name only, and ignores server edits and noise', () => {
    const edited = detectPostChanges('p1', base, { ...base, instagramCaption: 'new', updatedAt: 'x' }, { byServer: false });
    expect(edited).toHaveLength(1);
    expect(edited[0].details?.fields).toEqual(['instagramCaption']);
    expect(detectPostChanges('p1', base, { ...base, instagramCaption: 'new' }, { byServer: true })).toHaveLength(0);
    expect(detectPostChanges('p1', base, { ...base, updatedAt: 'y', insightsSyncedAt: 'z' }, { byServer: false })).toHaveLength(0);
  });
  it('records deletes', () => {
    expect(detectPostChanges('p1', base, undefined, { byServer: false })[0].event).toBe('post.deleted');
  });
});

describe('article changes', () => {
  it('records approval, going live and a cover made by AI', () => {
    const before = { brandId: 'nerdit', title: 'Excel tips', status: 'proposed' };
    expect(detectArticleChanges('a1', before, { ...before, status: 'approved' }, { byServer: false })[0].event).toBe('article.approved');
    expect(detectArticleChanges('a1', before, { ...before, status: 'published_site' }, { byServer: true })[0]).toMatchObject({ category: 'publish', event: 'article.live' });
    const cover = detectArticleChanges('a1', before, { ...before, coverImageUrl: 'https://x/c.png', coverMaker: 'ai' }, { byServer: true });
    expect(cover).toHaveLength(1);
    expect(cover[0]).toMatchObject({ event: 'article.cover_added', label: 'Article cover made by AI', category: 'tools' });
  });
});

describe('team changes', () => {
  it('flags someone made admin for a warning', () => {
    const out = detectUserChanges('u1', { email: 'a@b.in', globalRole: 'manager', status: 'active' }, { email: 'a@b.in', globalRole: 'admin', status: 'active' });
    expect(out[0]).toMatchObject({ event: 'team.made_admin', alert: true });
  });
  it('records blocking a member', () => {
    const out = detectUserChanges('u1', { email: 'a@b.in', status: 'active' }, { email: 'a@b.in', status: 'disabled' });
    expect(out[0].event).toBe('team.member_disabled');
  });
});

describe('WhatsApp login states', () => {
  it('records QR, linked, replaced (with warning) and drops, never the QR', () => {
    const qr = detectWaAccountChanges('fv', 'acc', { state: 'starting' }, { state: 'waiting_for_qr', qrDataUrl: 'data:image/png;base64,AAAA' });
    expect(qr[0].event).toBe('whatsapp.qr_shown');
    expect(JSON.stringify(qr)).not.toContain('base64');
    const linked = detectWaAccountChanges('fv', 'acc', { state: 'connecting' }, { state: 'open', linkedNumber: '919876543210' });
    expect(linked[0].event).toBe('whatsapp.linked');
    expect(detectWaAccountChanges('fv', 'acc', { state: 'open' }, { state: 'replaced' })[0]).toMatchObject({ alert: true, result: 'failed' });
    expect(detectWaAccountChanges('fv', 'acc', { state: 'open' }, { state: 'disconnected' })[0].event).toBe('whatsapp.disconnected');
    expect(detectWaAccountChanges('fv', 'acc', { state: 'reconnecting' }, { state: 'open' })).toHaveLength(0);
    expect(detectWaAccountChanges('fv', 'acc', { state: 'open', pairingCode: '1' }, { state: 'open', pairingCode: '2' })).toHaveLength(0);
  });
});

describe('Canva and AI jobs', () => {
  const job = { brandId: 'fv', type: 'cover', input: { articleId: 'a1', maker: 'canva' }, status: 'queued' };
  it('records the call, the design coming back and failures with time taken', () => {
    expect(detectPcJobChanges('j1', undefined, job)[0].event).toBe('tool.queued');
    expect(detectPcJobChanges('j1', job, { ...job, status: 'running' })[0].label).toBe('Canva called');
    const done = detectPcJobChanges('j1', { ...job, status: 'running' }, { ...job, status: 'done', claimedAt: '2026-12-16T10:00:00Z', finishedAt: '2026-12-16T10:02:00Z' });
    expect(done[0]).toMatchObject({ event: 'tool.returned', label: 'Canva design returned' });
    expect(done[0].details?.durationSec).toBe(120);
    const ai = { ...job, input: { articleId: 'a1', maker: 'ai' } };
    const failed = detectPcJobChanges('j1', { ...ai, status: 'running' }, { ...ai, status: 'failed', error: 'Gemini quota hit' });
    expect(failed[0]).toMatchObject({ label: 'AI image maker failed', result: 'failed', error: 'Gemini quota hit' });
  });
  it('records a design waiting for Canva', () => {
    const out = detectDesignRequestChanges('d1', { brandId: 'fv', topic: 't', status: 'waiting_for_pc' }, { brandId: 'fv', topic: 't', status: 'waiting_for_canva' });
    expect(out[0].event).toBe('design.waiting_for_canva');
  });
  it('accepts only known PC tool steps', () => {
    const items = cleanBridgeActivity([
      { tool: 'canva', step: 'call', jobId: 'job_1', purpose: 'cover' },
      { tool: 'gemini', step: 'fail', error: 'quota key=abcdefghij', ms: 1200.6 },
      { tool: 'rm -rf', step: 'call' },
      { tool: 'canva', step: 'explode' },
      { tool: 'canva', step: 'return', jobId: '../../etc' },
    ]);
    expect(items).toHaveLength(3);
    expect(items[1]).toMatchObject({ ms: 1201 });
    expect(items[1].error).not.toContain('abcdefghij');
    expect(items[2].jobId).toBeUndefined();
    expect(bridgeActivityDraft(items[0], 'fv').label).toBe('Canva called for an article cover');
    expect(cleanBridgeActivity(new Array(50).fill({ tool: 'canva', step: 'call' }))).toHaveLength(20);
  });
});

describe('sign-ins and warnings', () => {
  it('keeps only known failure codes', () => {
    expect(cleanSignInFailureCode('auth/wrong-password')).toBe('auth/wrong-password');
    expect(cleanSignInFailureCode('<script>')).toBe('other');
  });
  it('names devices roughly', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile Safari/604.1')).toBe('Safari on iPhone');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit Chrome/120.0 Safari/537.36')).toBe('Chrome on Windows');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36 Edg/120')).toBe('Edge on Windows');
  });
  it('warns once when a 15-minute counter reaches its limit', () => {
    let c = bumpWindowCounter(undefined, 0);
    const crossed: number[] = [];
    for (let i = 2; i <= 7; i++) {
      c = bumpWindowCounter(c, i * 1000);
      if (counterJustCrossed('sign_in_failed_email', c)) crossed.push(c.count);
    }
    expect(crossed).toEqual([5]);
    expect(bumpWindowCounter(c, 16 * 60_000).count).toBe(1);
  });
});

describe('admin page helpers', () => {
  const e: AuditEntry = {
    at: '2026-12-16T18:49:00.000Z',
    atMs: Date.parse('2026-12-16T18:49:00.000Z'),
    category: 'publish',
    event: 'post.failed',
    label: 'Post failed to publish',
    result: 'failed',
    actorKind: 'server',
    brandId: 'fv',
    details: { title: 'Diwali offer' },
    source: 'trigger',
  };
  it('filters and searches', () => {
    expect(auditEntryMatches(e, { category: 'publish', text: 'diwali' })).toBe(true);
    expect(auditEntryMatches(e, { result: 'ok' })).toBe(false);
    expect(auditEntryMatches(e, { brandId: 'nerdit' })).toBe(false);
  });
  it('shows India time', () => {
    expect(formatIst(e.at)).toMatch(/17 Dec 2026, 12:19\s?am/i);
  });
  it('lists changed field names only', () => {
    expect(changedFields({ a: 1, updatedAt: 1 }, { a: 2, updatedAt: 2, b: 3 })).toEqual(['a', 'b']);
  });
  it('formats CSV log exports with IST time and formula-injection protection', () => {
    const csv = auditEntriesToCsv(
      [{ ...e, error: '=CMD()', details: { note: 'a, "b"' } }],
      (id) => (id === 'fv' ? 'Future Vision' : id || ''),
    );
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Time (IST),Time (ISO),Action');
    expect(lines[1]).toContain('Future Vision');
    expect(lines[1]).toContain("'=CMD()");
    expect(lines[1]).toContain('"note: a, ""b"""');
    expect(auditLogFilename('csv', new Date('2026-12-17T19:00:00.000Z'))).toBe('brand-studio-activity-log-2026-12-18.csv');
  });
});
