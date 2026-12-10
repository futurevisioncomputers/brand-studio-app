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
  skippedSelf: number;
  skippedExpired: number;
  errors: string[];
}

export interface DmLogState {
  status?: 'sent' | 'failed';
  attempts?: number;
}

const SEVEN_DAYS_MS = 7 * 86_400_000;
const MAX_COMMENTS_PER_POST = 200;
const MAX_DM_FAIL_ATTEMPTS = 3;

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

/** Tests that an Instagram token has comments + messaging permissions before switching Comment-to-DM rules on. */
export async function testInstagramCommentPermissions(
  igSecret: SecretPayload,
  fetchImpl: FetchLike = fetch,
): Promise<{ ok: boolean; username?: string; hasCommentsAccess: boolean; hasMessagingAccess: boolean; message: string }> {
  if (!igSecret.accessToken || !igSecret.accountId) {
    return {
      ok: false,
      hasCommentsAccess: false,
      hasMessagingAccess: false,
      message: 'Instagram account is not connected with an access token.',
    };
  }
  const api = instagramApiBase(igSecret.accessToken);
  const igUser = encodeURIComponent(igSecret.accountId);
  const tok = encodeURIComponent(igSecret.accessToken);

  const profRes = await fetchImpl(`${api}/${igUser}?fields=id,username&access_token=${tok}`);
  if (!profRes.ok) {
    return {
      ok: false,
      hasCommentsAccess: false,
      hasMessagingAccess: false,
      message: `Instagram profile lookup failed (${profRes.status}). Reconnect Instagram first.`,
    };
  }
  const profBody = (await profRes.json()) as { username?: string };
  const mediaRes = await fetchImpl(`${api}/${igUser}/media?fields=id,comments.limit(1){id}&limit=1&access_token=${tok}`);
  const hasCommentsAccess = mediaRes.ok;

  const convRes = await fetchImpl(`${api}/${igUser}/conversations?platform=instagram&limit=1&access_token=${tok}`);
  const hasMessagingAccess = convRes.ok;

  if (!hasCommentsAccess || !hasMessagingAccess) {
    const missing = [!hasCommentsAccess ? 'instagram_manage_comments' : '', !hasMessagingAccess ? 'instagram_manage_messages' : '']
      .filter(Boolean)
      .join(' & ');
    return {
      ok: false,
      username: profBody.username,
      hasCommentsAccess,
      hasMessagingAccess,
      message: `Missing Meta Instagram permission(s): ${missing}. Re-authorize Instagram with comments & messaging access.`,
    };
  }
  return {
    ok: true,
    username: profBody.username,
    hasCommentsAccess: true,
    hasMessagingAccess: true,
    message: `Verified Instagram comments & DM permissions for @${profBody.username || igSecret.accountId}.`,
  };
}

/**
 * Checks recent Instagram media comments inside the existing 15-minute scheduler job.
 * - Skips brand's own username (never answers its own First Comment prompts)
 * - Pages through up to 200 comments per post (last 7 days only)
 * - Stops retrying a failing comment after 3 attempts and surfaces errors cleanly
 */
export async function processInstagramCommentAutomationsForBrand(
  brand: BrandProfile,
  igSecret: SecretPayload,
  deps: {
    hasProcessedComment?: (commentId: string) => Promise<boolean>;
    getCommentState?: (commentId: string) => Promise<DmLogState | null>;
    recordProcessedAndEnquiry: (
      comment: IgCommentRecord,
      rule: CommentDmRule,
      dmText: string,
      enquiry: Enquiry,
    ) => Promise<void>;
    recordDmFailure?: (comment: IgCommentRecord, rule: CommentDmRule, errorMsg: string) => Promise<void>;
    fetchImpl?: FetchLike;
    nowMs?: number;
    baseOrigin?: string;
  },
): Promise<CommentAutomationResult> {
  const activeRules = (brand.commentAutomationRules ?? []).filter((r) => r.active && r.keyword.trim() && r.replyDmText.trim());
  if (activeRules.length === 0 || !igSecret.accessToken || !igSecret.accountId) {
    return { checkedComments: 0, sentDms: 0, skippedDuplicate: 0, skippedSelf: 0, skippedExpired: 0, errors: [] };
  }

  const f = deps.fetchImpl ?? fetch;
  const nowMs = deps.nowMs ?? Date.now();
  const api = instagramApiBase(igSecret.accessToken);
  const igUser = encodeURIComponent(igSecret.accountId);
  const tokEnc = encodeURIComponent(igSecret.accessToken);
  const result: CommentAutomationResult = {
    checkedComments: 0,
    sentDms: 0,
    skippedDuplicate: 0,
    skippedSelf: 0,
    skippedExpired: 0,
    errors: [],
  };

  // Fix 13: Fetch own IG username once per run so First Comment prompts by the brand never trigger self-DMs.
  let selfUsername = (igSecret.accountLabel || '').replace(/^@+/, '').trim().toLowerCase();
  const profRes = await f(`${api}/${igUser}?fields=username&access_token=${tokEnc}`).catch(() => null);
  if (profRes && profRes.ok) {
    const profBody = (await profRes.json().catch(() => ({}))) as { username?: string };
    if (profBody.username) {
      selfUsername = profBody.username.replace(/^@+/, '').trim().toLowerCase();
    }
  }

  const mediaRes = await f(
    `${api}/${igUser}/media?fields=${encodeURIComponent('id,permalink,timestamp,comments.limit(50){id,text,username,timestamp}')}&limit=25&access_token=${tokEnc}`,
  );
  if (!mediaRes.ok) {
    const errText = await mediaRes.text().catch(() => mediaRes.statusText);
    result.errors.push(`Instagram media/comments fetch HTTP ${mediaRes.status}: ${errText.slice(0, 160)}`);
    return result;
  }

  type RawComment = { id?: string; text?: string; username?: string; timestamp?: string };
  type CommentsPage = { data?: RawComment[]; paging?: { cursors?: { after?: string }; next?: string } };
  const mediaBody = (await mediaRes.json()) as {
    data?: Array<{
      id?: string;
      permalink?: string;
      timestamp?: string;
      comments?: CommentsPage;
    }>;
  };

  for (const media of mediaBody.data ?? []) {
    const mediaId = String(media.id || '');
    // Fix 15: Only scan posts published in the last 7 days.
    if (media.timestamp) {
      const mTs = Date.parse(media.timestamp);
      if (Number.isFinite(mTs) && nowMs - mTs > SEVEN_DAYS_MS) continue;
    }

    const allComments: RawComment[] = [];
    let page: CommentsPage | undefined = media.comments;
    while (page?.data && allComments.length < MAX_COMMENTS_PER_POST) {
      for (const item of page.data) {
        if (allComments.length >= MAX_COMMENTS_PER_POST) break;
        allComments.push(item);
      }
      const after = page.paging?.cursors?.after;
      if (!after || allComments.length >= MAX_COMMENTS_PER_POST) break;
      const nextRes = await f(
        `${api}/${encodeURIComponent(mediaId)}/comments?fields=id,text,username,timestamp&limit=50&after=${encodeURIComponent(after)}&access_token=${tokEnc}`,
      ).catch(() => null);
      if (!nextRes || !nextRes.ok) break;
      page = (await nextRes.json().catch(() => ({}))) as CommentsPage;
    }

    for (const c of allComments) {
      const commentId = String(c.id || '');
      const text = String(c.text || '').trim();
      if (!commentId || !text) continue;
      result.checkedComments += 1;

      const commenterUser = String(c.username || '').replace(/^@+/, '').trim().toLowerCase();
      if (selfUsername && commenterUser && commenterUser === selfUsername) {
        result.skippedSelf += 1;
        continue;
      }

      const tsMs = c.timestamp ? Date.parse(c.timestamp) : nowMs;
      if (Number.isFinite(tsMs) && nowMs - tsMs > SEVEN_DAYS_MS) {
        result.skippedExpired += 1;
        continue;
      }

      const matchedRule = matchCommentDmRule(text, activeRules);
      if (!matchedRule) continue;

      if (deps.getCommentState) {
        const state = await deps.getCommentState(commentId);
        if (state && (state.status === 'sent' || (state.status === 'failed' && (state.attempts ?? 0) >= MAX_DM_FAIL_ATTEMPTS))) {
          result.skippedDuplicate += 1;
          continue;
        }
      } else if (deps.hasProcessedComment && (await deps.hasProcessedComment(commentId))) {
        result.skippedDuplicate += 1;
        continue;
      }

      const dmText = buildCommentDmPayload(matchedRule, brand, deps.baseOrigin);
      const dmRes = await f(`${api}/${igUser}/messages?access_token=${tokEnc}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { comment_id: commentId },
          message: { text: dmText },
        }),
      });
      if (!dmRes.ok) {
        const errText = await dmRes.text().catch(() => dmRes.statusText);
        const msg = `DM reply for ${commentId} failed (${dmRes.status}): ${errText.slice(0, 160)}`;
        result.errors.push(msg);
        await deps.recordDmFailure?.(
          { id: commentId, text, username: c.username, timestamp: c.timestamp, mediaId, permalink: media.permalink },
          matchedRule,
          msg,
        );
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
