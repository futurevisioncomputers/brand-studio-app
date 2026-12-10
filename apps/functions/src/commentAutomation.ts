import {
  detectLeadKeywords,
  type BrandProfile,
  type CommentDmRule,
  type Enquiry,
} from '@brand-studio/shared';
import type { SecretPayload } from './brandService';
import { instagramApiBase, type FetchLike } from './livePublisher';

export interface IgCommentRecord {
  id: string;
  text: string;
  username?: string;
  timestamp?: string;
  mediaId: string;
  permalink?: string;
}

export interface CommentAutomationResult {
  checkedComments: number;
  sentDms: number;
  skippedDuplicate: number;
  skippedExpired: number;
  errors: string[];
}

const SEVEN_DAYS_MS = 7 * 86_400_000;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Matches an Instagram comment against active keyword rules (longest keyword first, whole-word/phrase). */
export function matchCommentDmRule(commentText: string, rules: readonly CommentDmRule[] = []): CommentDmRule | null {
  const clean = String(commentText || '').trim();
  if (!clean) return null;

  const sorted = [...rules]
    .filter((r) => r.active && r.keyword.trim() && r.replyDmText.trim())
    .sort((a, b) => b.keyword.trim().length - a.keyword.trim().length);

  for (const rule of sorted) {
    const kw = rule.keyword.trim();
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegex(kw)}($|[^\\p{L}\\p{N}_])`, 'iu');
    if (pattern.test(clean)) return rule;
  }
  return null;
}

/** Builds the DM message text, resolving any `{{link}}` token with tracked `/l/<code>` or brand website. */
export function buildCommentDmPayload(rule: CommentDmRule, brand: BrandProfile, baseOrigin = 'https://fv-brand-studio.web.app'): string {
  const cleanCode = rule.trackedLinkCode?.trim();
  const trackedUrl = cleanCode
    ? `${baseOrigin.replace(/\/+$/, '')}/l/${encodeURIComponent(cleanCode)}`
    : brand.website;
  const raw = rule.replyDmText.trim();
  if (raw.includes('{{link}}')) {
    return raw.replace(/\{\{link\}\}/g, trackedUrl);
  }
  if (rule.trackedLinkCode?.trim() && !raw.includes(trackedUrl)) {
    return `${raw}\n\n${trackedUrl}`;
  }
  return raw;
}

/**
 * Checks recent Instagram media comments inside the existing 15-minute scheduler job.
 * Respects Meta's official 7-day Private Reply window and enforces 1 DM per `commentId` via dedupe store.
 */
export async function processInstagramCommentAutomationsForBrand(
  brand: BrandProfile,
  igSecret: SecretPayload,
  deps: {
    hasProcessedComment: (commentId: string) => Promise<boolean>;
    recordProcessedAndEnquiry: (
      comment: IgCommentRecord,
      rule: CommentDmRule,
      dmText: string,
      enquiry: Enquiry,
    ) => Promise<void>;
    fetchImpl?: FetchLike;
    nowMs?: number;
    baseOrigin?: string;
  },
): Promise<CommentAutomationResult> {
  const activeRules = (brand.commentAutomationRules ?? []).filter((r) => r.active && r.keyword.trim() && r.replyDmText.trim());
  if (activeRules.length === 0 || !igSecret.accessToken || !igSecret.accountId) {
    return { checkedComments: 0, sentDms: 0, skippedDuplicate: 0, skippedExpired: 0, errors: [] };
  }

  const f = deps.fetchImpl ?? fetch;
  const nowMs = deps.nowMs ?? Date.now();
  const api = instagramApiBase(igSecret.accessToken);
  const igUser = encodeURIComponent(igSecret.accountId);
  const result: CommentAutomationResult = {
    checkedComments: 0,
    sentDms: 0,
    skippedDuplicate: 0,
    skippedExpired: 0,
    errors: [],
  };

  const mediaRes = await f(
    `${api}/${igUser}/media?fields=${encodeURIComponent('id,permalink,comments.limit(25){id,text,username,timestamp}')}&limit=10&access_token=${encodeURIComponent(igSecret.accessToken)}`,
  );
  if (!mediaRes.ok) {
    const errText = await mediaRes.text().catch(() => mediaRes.statusText);
    result.errors.push(`Instagram media/comments fetch HTTP ${mediaRes.status}: ${errText.slice(0, 160)}`);
    return result;
  }

  const mediaBody = (await mediaRes.json()) as {
    data?: Array<{
      id?: string;
      permalink?: string;
      comments?: { data?: Array<{ id?: string; text?: string; username?: string; timestamp?: string }> };
    }>;
  };

  for (const media of mediaBody.data ?? []) {
    const mediaId = String(media.id || '');
    for (const c of media.comments?.data ?? []) {
      const commentId = String(c.id || '');
      const text = String(c.text || '').trim();
      if (!commentId || !text) continue;
      result.checkedComments += 1;

      const tsMs = c.timestamp ? Date.parse(c.timestamp) : nowMs;
      if (Number.isFinite(tsMs) && nowMs - tsMs > SEVEN_DAYS_MS) {
        result.skippedExpired += 1;
        continue;
      }

      const matchedRule = matchCommentDmRule(text, activeRules);
      if (!matchedRule) continue;

      if (await deps.hasProcessedComment(commentId)) {
        result.skippedDuplicate += 1;
        continue;
      }

      const dmText = buildCommentDmPayload(matchedRule, brand, deps.baseOrigin);
      const dmRes = await f(`${api}/${igUser}/messages?access_token=${encodeURIComponent(igSecret.accessToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { comment_id: commentId },
          message: { text: dmText },
        }),
      });
      if (!dmRes.ok) {
        const errText = await dmRes.text().catch(() => dmRes.statusText);
        result.errors.push(`DM reply for ${commentId} failed (${dmRes.status}): ${errText.slice(0, 160)}`);
        continue;
      }

      if (matchedRule.commentReplyText?.trim()) {
        await f(`${api}/${encodeURIComponent(commentId)}/replies`, {
          method: 'POST',
          body: new URLSearchParams({
            message: matchedRule.commentReplyText.trim(),
            access_token: igSecret.accessToken,
          }),
        }).catch(() => {});
      }

      const nowIso = new Date(nowMs).toISOString();
      const enquiry: Enquiry = {
        id: `enq-igc-${commentId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
        brandId: brand.id,
        source: 'ig_comment',
        platform: 'instagram',
        customerName: c.username ? `@${c.username.replace(/^@+/, '')}` : 'Instagram commenter',
        contact: c.username ? `ig:@${c.username.replace(/^@+/, '')}` : commentId,
        message: `[Keyword: ${matchedRule.keyword}] ${text}`.slice(0, 400),
        matchedKeywords: Array.from(
          new Set([matchedRule.keyword, ...detectLeadKeywords(text, brand.leadKeywords)]),
        ),
        status: 'new',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await deps.recordProcessedAndEnquiry(
        { id: commentId, text, username: c.username, timestamp: c.timestamp, mediaId, permalink: media.permalink },
        matchedRule,
        dmText,
        enquiry,
      );
      result.sentDms += 1;
    }
  }

  return result;
}
