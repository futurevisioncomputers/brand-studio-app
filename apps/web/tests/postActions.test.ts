import { describe, expect, it } from 'vitest';
import { approveLabel, approvedToast, scheduleLine } from '../src/utils/postActions';

// Owner 2026-12-14: a post with no date posts as soon as it is approved, so say so.
describe('approve wording for a post with no date', () => {
  const undated = { title: 'Python vs Data Analytics', status: 'pending' as const, scheduledAt: '' };
  const dated = { title: 'Daily', status: 'pending' as const, scheduledAt: '2026-12-15T06:00:00.000Z' };

  it('says the post goes out now when it has no date', () => {
    expect(approveLabel(undated, { manual: false, long: false })).toBe('Approve & post now');
    expect(approveLabel(undated, { manual: false, long: true })).toBe('Approve & post now');
    expect(scheduleLine(undated)).toBe('Posts as soon as you approve');
    expect(approvedToast(undated)).toBe('Approved "Python vs Data Analytics". It posts within 15 minutes.');
  });

  it('keeps the usual wording for a dated post and for Post by hand', () => {
    expect(approveLabel(dated, { manual: false, long: false })).toBe('Approve');
    expect(approveLabel(dated, { manual: false, long: true })).toBe('Approve, posts automatically');
    expect(approveLabel(undated, { manual: true, long: true })).toBe('Approve, post by hand');
    expect(scheduleLine(dated)).toBe('Tue, 15 Dec, 11:30 AM');
    expect(approvedToast(dated)).toBe('Approved "Daily". Scheduled for Tue, 15 Dec, 11:30 AM.');
    expect(scheduleLine({ ...undated, status: 'posted' })).toBe('Not scheduled');
  });
});
