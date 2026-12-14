import { formatHumanSchedule } from '../components/ui/StudioStatus';

type PostLike = { title: string; status: string; scheduledAt?: string };

/** A waiting post with no valid date posts as soon as it is approved (approvePost sets its time to now). */
function postsOnApprove(post: PostLike): boolean {
  if (post.status !== 'pending') return false;
  const iso = String(post.scheduledAt || '');
  return !iso || Number.isNaN(new Date(iso).getTime());
}

/** The Approve button's words: on the card (short) or in the details panel (long). */
export function approveLabel(post: PostLike, opts: { manual: boolean; long: boolean }): string {
  if (opts.manual) return 'Approve, post by hand';
  if (postsOnApprove(post)) return 'Approve & post now';
  return opts.long ? 'Approve, posts automatically' : 'Approve';
}

/** The schedule line under a post's title. */
export function scheduleLine(post: PostLike): string {
  return postsOnApprove(post) ? 'Posts as soon as you approve' : formatHumanSchedule(post.scheduledAt);
}

/** The note shown after Approve (not for Post by hand). */
export function approvedToast(post: PostLike): string {
  return postsOnApprove(post)
    ? `Approved "${post.title}". It posts within 15 minutes.`
    : `Approved "${post.title}". Scheduled for ${formatHumanSchedule(post.scheduledAt)}.`;
}
