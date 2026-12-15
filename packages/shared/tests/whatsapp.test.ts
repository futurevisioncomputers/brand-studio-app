import { describe, expect, it } from 'vitest';
import {
  buildScannerActionReportFallback,
  classifyScannerContact,
  evaluateChatbotReplyGuard,
  maskPiiForLlm,
  normalizeDigitsForGuard,
  canPerformAction,
} from '../src';

describe('whatsapp shared helpers', () => {
  it('filters personal saved contacts cleanly while preserving unknown and marker contacts', () => {
    expect(classifyScannerContact({ name: '', phone: '919800001111' })).toEqual({ allowed: true, label: 'new' });
    expect(classifyScannerContact({ name: 'Riya Enq Python', phone: '919800002222' })).toEqual({ allowed: true, label: 'enquiry' });
    expect(classifyScannerContact({ name: 'PriyaEnq', phone: '919800002223' })).toEqual({ allowed: true, label: 'enquiry' });
    expect(classifyScannerContact({ name: 'EnqRahul', phone: '919800002224' })).toEqual({ allowed: true, label: 'enquiry' });
    expect(classifyScannerContact({ name: 'Amit Vesu', phone: '919800003333' })).toEqual({ allowed: true, label: 'student' });
    expect(classifyScannerContact({ name: 'Gopal Uncle', phone: '919800004444' })).toEqual({ allowed: false, reason: 'personal' });
    expect(classifyScannerContact({ name: 'Palak', phone: '919800005555' })).toEqual({ allowed: false, reason: 'personal' });
    expect(classifyScannerContact({ name: 'Family Group', phone: '123@g.us', isGroup: true })).toEqual({ allowed: false, reason: 'group' });
    expect(
      classifyScannerContact(
        { name: 'Enq Test', phone: '+91 98000-02222' },
        { personalFilter: true, blockedPhones: ['919800002222'] },
      ),
    ).toEqual({ allowed: false, reason: 'blocked' });
  });

  it('masks emails and phone numbers for LLM safety and normalizes Indic digits', () => {
    expect(maskPiiForLlm('Call +91 98257 71678 or mail test@example.com about 2 months batch')).toBe(
      'Call [phone] or mail [email] about 2 months batch',
    );
    expect(normalizeDigitsForGuard('₹५००० and ૩૦ days')).toBe('₹5000 and 30 days');
  });

  it('enforces chatbot auto-reply code guard for fees, discounts, and unlisted numbers', () => {
    const sheet = 'Future Vision Computers centres: Vesu, Citylight, Pal. Timings: 9 AM to 8 PM. Batches: 3 months.';
    expect(
      evaluateChatbotReplyGuard({
        intent: 'timings_location',
        safe: true,
        reply: 'Our Vesu and Citylight centres run from 9 AM to 8 PM.',
        factSheet: sheet,
      }),
    ).toEqual({ allowAutoSend: true, reason: 'Safe intent backed by approved fact sheet.' });

    expect(
      evaluateChatbotReplyGuard({
        intent: 'fees',
        safe: true,
        reply: 'We have a 3 months batch.',
        factSheet: sheet,
      }).allowAutoSend,
    ).toBe(false);

    expect(
      evaluateChatbotReplyGuard({
        intent: 'course_info',
        safe: true,
        reply: 'Batch starts in 12 weeks for ₹5000.',
        factSheet: sheet,
      }).allowAutoSend,
    ).toBe(false);

    expect(
      evaluateChatbotReplyGuard({
        intent: 'course_info',
        safe: true,
        reply: 'Our new batch has 6 modules.',
        factSheet: sheet,
      }).allowAutoSend,
    ).toBe(false);
  });

  it('builds 4-part scanner report (workDone, pendingWork, whatToDo, suggestedReplies) ignoring personal chats', () => {
    const report = buildScannerActionReportFallback({
      brandId: 'futurevision',
      brandName: 'Future Vision',
      website: 'https://futurevisioncomputers.com',
      chats: [
        { phone: '919800001111', name: 'Mom Home', lastMessage: 'Come home early', lastMessageBy: 'customer' },
        { phone: '919800002222', name: 'Priya Enq DA', lastMessage: 'What is Python fee?', lastMessageBy: 'customer', adTitle: 'Python Ad' },
        { phone: '919800003333', name: 'Rajesh Citylight', lastMessage: 'Notes sent!', lastMessageBy: 'staff' },
      ],
    });
    expect(report.totals).toEqual({
      scannedChats: 3,
      filteredPersonal: 1,
      enquiryCount: 1,
      workDoneCount: 1,
      pendingCount: 1,
      followUpDueCount: 0,
    });
    expect(report.workDone[0]?.name).toBe('Rajesh Citylight');
    expect(report.pendingWork[0]?.priority).toBe('high');
    expect(report.suggestedReplies[0]?.needsHumanCheck).toBe(true);
    expect(report.whatToDo.length).toBeGreaterThan(0);
  });

  it('grants wa_view and wa_reply to brand_manager and hides whatsapp rights from poster', () => {
    const bm = { uid: 'u1', email: 'a@b.com', displayName: 'BM', globalRole: null, brandRoles: { futurevision: 'brand_manager' as const }, status: 'active' as const, createdAt: '' };
    const poster = { uid: 'u2', email: 'c@b.com', displayName: 'P', globalRole: null, brandRoles: { futurevision: 'poster' as const }, status: 'active' as const, createdAt: '' };
    expect(canPerformAction(bm, 'wa_view', 'futurevision')).toBe(true);
    expect(canPerformAction(bm, 'wa_reply', 'futurevision')).toBe(true);
    expect(canPerformAction(bm, 'wa_manage', 'futurevision')).toBe(false);
    expect(canPerformAction(poster, 'wa_view', 'futurevision')).toBe(false);
  });
});
