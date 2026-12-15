import { describe, expect, it } from 'vitest';
import {
  answerWhatsAppReportQuestion,
  buildAdvancedWhatsAppReport,
  buildScannerActionReportFallback,
  classifyScannerContact,
  classifyUnsavedChatCategory,
  classifyConversationIntelligently,
  deriveWhatsAppClassificationFromFactSheet,
  detectFollowUpStepFromText,
  evaluateChatbotReplyGuard,
  getBrandSimpleLabelTitle,
  isPersonalContactNameHidden,
  maskPiiForLlm,
  normalizeDigitsForGuard,
  resolveSimpleWhatsAppLabel,
  resolveThreadFollowUpInfo,
  suggestedFollowUpMessageForThread,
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

  it('grants whatsapp self-manage rights to brand_manager and hides whatsapp rights from poster', () => {
    const bm = { uid: 'u1', email: 'a@b.com', displayName: 'BM', globalRole: null, brandRoles: { futurevision: 'brand_manager' as const }, status: 'active' as const, createdAt: '' };
    const poster = { uid: 'u2', email: 'c@b.com', displayName: 'P', globalRole: null, brandRoles: { futurevision: 'poster' as const }, status: 'active' as const, createdAt: '' };
    expect(canPerformAction(bm, 'wa_view', 'futurevision')).toBe(true);
    expect(canPerformAction(bm, 'wa_reply', 'futurevision')).toBe(true);
    expect(canPerformAction(bm, 'wa_manage', 'futurevision')).toBe(true);
    expect(canPerformAction(bm, 'wa_unlock_personal', 'futurevision')).toBe(false);
    expect(canPerformAction(poster, 'wa_view', 'futurevision')).toBe(false);
    const admin = { uid: 'u0', email: 'owner@brandstudio.local', displayName: 'Owner', globalRole: 'admin' as const, brandRoles: {}, status: 'active' as const, createdAt: '' };
    expect(canPerformAction(admin, 'wa_unlock_personal', 'futurevision')).toBe(true);
  });

  it('derives brand-specific labels, markers, and Fact Sheet inquiry keywords for non-institute businesses', () => {
    const akruti = deriveWhatsAppClassificationFromFactSheet({
      brandId: 'akruti-sarees',
      brandName: 'Akruti Sarees',
      factSheet: 'Designer Banarasi silk sarees, bridal lehenga collection, Ghod Dod Road showroom.',
      cities: ['Surat'],
    });
    expect(akruti.labelTitles.student).toBe('Customer / Buyer');
    expect(akruti.labelTitles.inquiry).toBe('Product Inquiry');
    expect(akruti.enquiryKeywords).toContain('saree');
    expect(akruti.businessMarkers.student).toContain('customer');
    expect(akruti.businessMarkers.student).not.toContain('vesu');
    expect(getBrandSimpleLabelTitle('student', { labelTitles: akruti.labelTitles })).toBe('Customer / Buyer');
  });

  it('segregates unsaved numbers to brochure step 1 and saved ENQ threads into 4 follow-up steps', () => {
    const unsaved = resolveThreadFollowUpInfo({
      phone: '919800001111',
      label: 'new',
      customerType: 'new_enquiry',
      isSavedEnq: false,
      staffReplyCount: 2,
    });
    expect(unsaved.isUnsaved).toBe(true);
    expect(unsaved.step).toBe(1);

    const enqStep1 = resolveThreadFollowUpInfo({
      phone: '919800002222',
      customerName: 'ENQ 101 Priya',
      label: 'enquiry',
      customerType: 'new_enquiry',
      staffReplyCount: 0,
    });
    expect(enqStep1.isSavedEnq).toBe(true);
    expect(enqStep1.step).toBe(1);

    const enqStep3 = resolveThreadFollowUpInfo({
      phone: '919800002222',
      customerName: 'ENQ 101 Priya',
      label: 'enquiry',
      customerType: 'new_enquiry',
      staffReplyCount: 2,
    });
    expect(enqStep3.step).toBe(3);

    const msgUnsaved = suggestedFollowUpMessageForThread(
      'Future Vision Computers Institute',
      'https://futurevisioncomputers.com',
      undefined,
      { phone: '919800001111', label: 'new', isSavedEnq: false, followUpStep: 3 },
    );
    expect(msgUnsaved.step).toBe(1);
    expect(msgUnsaved.text.toLowerCase()).toContain('brochure');

    const msgStep4 = suggestedFollowUpMessageForThread(
      'Future Vision Computers Institute',
      'https://futurevisioncomputers.com',
      undefined,
      { phone: '919800002222', customerName: 'ENQ 101 Priya', label: 'enquiry', followUpStep: 4 },
    );
    expect(msgStep4.step).toBe(4);
    expect(msgStep4.text.toLowerCase()).toContain('final follow-up');
  });

  it('builds database-ready advanced WhatsApp report and answers targeted questions concisely', () => {
    const now = '2026-12-15T10:00:00.000Z';
    const report = buildAdvancedWhatsAppReport({
      brandId: 'futurevision',
      brandName: 'Future Vision Computers Institute',
      website: 'https://futurevisioncomputers.com',
      nowIso: now,
      threads: [
        {
          id: 'vesu__919800001111',
          phone: '+919800001111',
          customerName: '+919800001111',
          label: 'new',
          isSavedEnq: false,
          accountId: 'vesu',
          accountLabel: 'Vesu',
          lastMessageBy: 'customer',
          lastText: 'Python fees?',
          lastMessageAt: '2026-12-14T08:00:00.000Z',
          lastCustomerAt: '2026-12-14T08:00:00.000Z',
          status: 'open',
          adTitle: 'Python Course Surat',
        },
        {
          id: 'vesu__919800002222',
          phone: '+919800002222',
          customerName: 'ENQ 501 Riya',
          label: 'enquiry',
          isSavedEnq: true,
          followUpStep: 2,
          accountId: 'vesu',
          accountLabel: 'Vesu',
          lastMessageBy: 'staff',
          lastText: 'Sent brochure',
          lastMessageAt: '2026-12-14T09:00:00.000Z',
          lastCustomerAt: '2026-12-14T08:30:00.000Z',
          lastStaffAt: '2026-12-14T09:00:00.000Z',
          status: 'open',
        },
      ],
    });
    expect(report.funnel?.unsavedCount).toBe(1);
    expect(report.funnel?.savedEnqCount).toBe(1);
    expect(report.funnel?.steps.step1).toBe(1);
    expect(report.funnel?.steps.step2).toBe(1);
    expect(report.funnel?.urgent24hCount).toBe(1);
    expect(report.sla?.avgFirstResponseMinutes).toBe(30);
    expect(report.breakdowns?.byTopic.map((t) => t.topic)).toContain('Python');
    expect(report.breakdowns?.byAd[0]?.adTitle).toBe('Python Course Surat');

    const unsavedAns = answerWhatsAppReportQuestion(report, { question: 'show unsaved numbers to save as ENQ' });
    expect(unsavedAns.items).toHaveLength(1);
    expect(unsavedAns.items[0]?.phone).toBe('+919800001111');

    const step2Ans = answerWhatsAppReportQuestion(report, { intent: 'step_queue', step: 2 });
    expect(step2Ans.items).toHaveLength(1);
    expect(step2Ans.items[0]?.name).toBe('ENQ 501 Riya');
  });

  it('segregates unsaved threads into enquiry (address shared), marketing (image/brochure), or other', () => {
    expect(classifyUnsavedChatCategory({ text: 'Citylight Center https://maps.app.goo.gl/abc' })).toBe('enquiry');
    expect(classifyUnsavedChatCategory({ text: '[photo]', mediaType: 'image' })).toBe('marketing');
    expect(classifyUnsavedChatCategory({ text: 'Special Diwali Discount 50% off brochure' })).toBe('marketing');
    expect(classifyUnsavedChatCategory({ text: 'Parcel delivered at gate' })).toBe('other');

    const unsavedMarketing = resolveThreadFollowUpInfo({
      phone: '919800009999',
      customerName: '+919800009999',
      label: 'marketing',
      isSavedEnq: false,
    });
    expect(unsavedMarketing.isUnsaved).toBe(true);
    expect(unsavedMarketing.isSavedEnq).toBe(false);
    expect(unsavedMarketing.category).toBe('marketing');

    const unsavedEnq = resolveThreadFollowUpInfo({
      phone: '919800009998',
      customerName: 'Amit',
      label: 'enquiry',
      isSavedEnq: false,
    });
    expect(unsavedEnq.isUnsaved).toBe(true);
    expect(unsavedEnq.isSavedEnq).toBe(false);
    expect(unsavedEnq.category).toBe('enquiry');

    expect(classifyScannerContact({ name: 'RahulStudent', phone: '919800001234' })).toEqual({
      allowed: true,
      label: 'student',
    });
    expect(classifyScannerContact({ name: 'Raj Enq Student', phone: '919800001235' })).toEqual({
      allowed: true,
      label: 'student',
    });
    const studentFromName = resolveThreadFollowUpInfo({
      phone: '919800001235',
      customerName: 'Raj Enq Student',
      label: 'enquiry',
      isSavedEnq: true,
    });
    expect(studentFromName.category).toBe('student');
    expect(studentFromName.isSavedEnq).toBe(false);
    expect(studentFromName.isUnsaved).toBe(false);

    // Privacy check: only ALREADY-SAVED contacts outside criteria hide messages; unsaved contacts with pushName show all messages
    expect(isPersonalContactNameHidden({ customerName: 'Swati', isSavedContact: true })).toBe(true);
    expect(isPersonalContactNameHidden({ customerName: 'Jagdish Somosa Wala', pushName: 'bajrgsaini' })).toBe(true);
    expect(isPersonalContactNameHidden('Mom Home')).toBe(true);
    expect(isPersonalContactNameHidden({ customerName: 'Rounak agrawal', pushName: 'Rounak agrawal', isSavedContact: false })).toBe(false);
    expect(isPersonalContactNameHidden({ customerName: 'Rounak agrawal', pushName: 'Rounak agrawal' })).toBe(false);
    expect(isPersonalContactNameHidden('+919800001111')).toBe(false);
    expect(isPersonalContactNameHidden('Riya Inquiry Python')).toBe(false);
    expect(isPersonalContactNameHidden('Amit Vesu')).toBe(false);
    expect(isPersonalContactNameHidden('Neha Citylight')).toBe(false);
    expect(isPersonalContactNameHidden('Raj Pal')).toBe(false);
    expect(isPersonalContactNameHidden('Devansh Students')).toBe(false);

    expect(
      classifyConversationIntelligently({
        customerName: 'Dev',
        isSavedContact: false,
        messages: [{ by: 'staff_phone', text: 'Future Vision Citylight Center https://maps.app.goo.gl/abc' }],
      }).label,
    ).toBe('inquiry');
    expect(
      classifyConversationIntelligently({
        customerName: '+916351844071',
        isSavedContact: false,
        messages: [
          { by: 'staff_phone', text: 'Citylight Center' },
          {
            by: 'staff_phone',
            text: 'Hello, We wanted to follow up and check if you have any update regarding joining the skill based courses.',
          },
        ],
      }).label,
    ).toBe('follow_up_1');
    expect(
      classifyConversationIntelligently({
        customerName: 'Bhagwat',
        isSavedContact: false,
        messages: [{ by: 'customer', text: '[document] Mindspark 2k27 Sponsorship.pdf' }],
      }).label,
    ).toBe('marketing');
    expect(
      classifyConversationIntelligently({
        customerName: 'Raj',
        isSavedContact: true,
        messages: [{ by: 'customer', text: 'Ok' }],
      }).label,
    ).toBe('personal');
    expect(resolveSimpleWhatsAppLabel({ label: 'personal' })).toBe('personal');
    expect(resolveSimpleWhatsAppLabel({ label: 'follow_up_2' })).toBe('follow_up_2');
    // Manually changing a saved personal contact to 'other' must stick and unlock its chat
    expect(isPersonalContactNameHidden({ customerName: 'Mom Home', label: 'other', manualCategory: true, isSavedContact: true })).toBe(false);
    expect(resolveSimpleWhatsAppLabel({ customerName: 'Mom Home', label: 'other', manualCategory: true, isSavedContact: true })).toBe('other');

    expect(detectFollowUpStepFromText('Citylight Center https://maps.app.goo.gl/abc')).toBe(1);
    expect(
      detectFollowUpStepFromText(
        'Hello, We wanted to follow up and check if you have any update regarding joining the skill based courses.',
      ),
    ).toBe(2);
    expect(
      detectFollowUpStepFromText(
        'Hello, this is a friendly reminder from Future Vision Computers about the course you had enquired about.',
      ),
    ).toBe(4);
  });
});
