import '@testing-library/jest-dom/vitest';
import { SEED_USERS } from '@brand-studio/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import LoginScreen from '../src/components/LoginScreen';
import { buildBrandMediaStoragePath, resolveQueryMode, stripUndefined } from '../src/services/cloudStore';

function openRoleMenuAndSwitch(uid: string) {
  fireEvent.click(screen.getByRole('button', { name: /Account & help preferences/i }));
  const userSelect = screen.getByLabelText(/Switch active user role/i);
  fireEvent.change(userSelect, { target: { value: uid } });
}

function getSidebarNav() {
  return screen.getByRole('navigation', { name: /Brand Studio navigation/i });
}

describe('Brand Studio Graphical App', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('supports per-brand mixed roles (self-serve brand_manager on Akruti, poster on Shaurya)', () => {
    render(<App />);
    const nav = getSidebarNav();
    expect(within(nav).getByRole('button', { name: /^Accounts & Settings$/i })).toBeInTheDocument();

    openRoleMenuAndSwitch('u-mixed');

    const brandSelect = screen.getByLabelText(/Active brand/i) as HTMLSelectElement;
    const options = Array.from(brandSelect.options).map((o) => o.value);
    expect(options).toContain('akruti-sarees');
    expect(options).toContain('shaurya-creation');
    expect(options).not.toContain('nerdit');

    // Brand Manager on Akruti: self-serves accounts, articles, approvals & enquiries; sees Accounts & Settings (without Team/System admin)
    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });
    expect(within(nav).getByRole('button', { name: /^New post$/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Accounts & Settings$/i })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    expect(screen.getByRole('tab', { name: /1\. Accounts & Keys/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /4\. Team & Integrations/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Invite member/i })).not.toBeInTheDocument();

    // Poster on Shaurya: sees Home, Post by hand, Social Posts; no New post / Articles / Accounts & Settings
    fireEvent.change(brandSelect, { target: { value: 'shaurya-creation' } });
    expect(within(nav).getByRole('button', { name: /^Post by hand/i })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /^New post$/i })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /^Articles$/i })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /^Accounts & Settings$/i })).not.toBeInTheDocument();
  });

  it('blocks Approve and Schedule automatically on a post with no picture or video (owner 2026-12-14)', () => {
    render(<App />);
    const nav = getSidebarNav();
    const brandSelect = screen.getByLabelText(/Active brand/i);

    // Future Vision's sample proposal has no media: badge shows, Approve is disabled.
    fireEvent.change(brandSelect, { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    expect(screen.getAllByText(/No picture yet/i).length).toBeGreaterThan(0);
    for (const b of screen.getAllByRole('button', { name: /^Approve/i })) expect(b).toBeDisabled();

    // Akruti's sample Reel waits in Post by hand with no video: it cannot be scheduled to post by itself.
    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });
    expect(screen.getAllByText(/No picture yet/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Schedule automatically/i })).toBeDisabled();
  });

  it('shows when each post and article was made, by which tool, and a missing cover (owner 2026-12-14)', () => {
    render(<App />);
    const nav = getSidebarNav();
    const brandSelect = screen.getByLabelText(/Active brand/i);

    // The sample post was saved before tools were recorded.
    fireEvent.change(brandSelect, { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    expect(screen.getAllByText('Made 8 Dec 2026, 3:30 pm IST · Not recorded').length).toBeGreaterThan(0);

    // The sample article has no cover and no cover job.
    fireEvent.change(brandSelect, { target: { value: 'nerdit' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Articles/i }));
    expect(screen.getAllByText('Made 8 Dec 2026, 2:30 pm IST · Not recorded').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No cover and no cover job').length).toBeGreaterThan(0);
  });

  it('supports Phase 2 ROI screens: Enquiries drawer keyword detection, Bio page & links, and Festivals/Shopify', () => {
    render(<App />);
    const nav = getSidebarNav();
    const brandSelect = screen.getByLabelText(/Active brand/i);
    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });

    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add enquiry by hand/i }));
    fireEvent.change(screen.getByPlaceholderText(/Customer Name/i), { target: { value: 'Kavita' } });
    fireEvent.change(screen.getByPlaceholderText(/Phone \/ WhatsApp/i), { target: { value: '+91 98250 11111' } });
    fireEvent.change(screen.getByPlaceholderText(/Looking for bridal saree/i), {
      target: { value: 'Share wholesale bridal price' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save enquiry/i }));
    expect(screen.getAllByText(/Kavita/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: /Bio & Links/i }));
    expect(screen.getByText(/Bio page visibility/i)).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    fireEvent.click(screen.getByRole('button', { name: /Seasonal & Products/i }));
    fireEvent.change(screen.getByPlaceholderText(/Royal Maroon Katan Silk Saree/i), {
      target: { value: 'Royal Maroon Katan Silk Saree' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create draft from product/i }));
    expect(screen.getByRole('button', { name: /New Arrival: Royal Maroon Katan Silk Saree/i })).toBeInTheDocument();
  });

  it('onboards a new brand via 3-step wizard and persists in localStorage', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Add brand$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Vastra Heritage/i), { target: { value: 'Kala Silk House' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Brand/i }));

    expect(screen.getByText(/Working on Kala Silk House/i)).toBeInTheDocument();
    expect(window.localStorage.getItem('brand-studio:local-state:v5')).toContain('Kala Silk House');
  });

  it('resolves scoped vs global cloud query modes and sanitizes Cloud Storage paths', () => {
    const admin = SEED_USERS.find((u) => u.uid === 'u-admin')!;
    const mixed = SEED_USERS.find((u) => u.uid === 'u-mixed')!;
    expect(resolveQueryMode(admin)).toEqual({ isGlobal: true, scopedBrandIds: [] });
    expect(resolveQueryMode(mixed)).toEqual({
      isGlobal: false,
      scopedBrandIds: ['akruti-sarees', 'shaurya-creation'],
    });
    expect(buildBrandMediaStoragePath('akruti-sarees', 'Bridal Silk Drop #1.mp4', 12345)).toBe(
      'brands/akruti-sarees/media/12345-Bridal_Silk_Drop__1.mp4',
    );
  });

  it('renders invite-only Firebase LoginScreen states (no public signup, unverified gate, unprovisioned bootstrap)', () => {
    const onBootstrap = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<LoginScreen mode="unauthenticated" />);
    expect(screen.getByRole('button', { name: /Continue with Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In with Email/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Account/i })).not.toBeInTheDocument();

    rerender(<LoginScreen mode="unverified" email="stranger@akruti.in" uid="uid-unver" />);
    expect(screen.getByText(/Email Ownership Verification Required/i)).toBeInTheDocument();

    rerender(
      <LoginScreen
        mode="unprovisioned"
        email="ops@futurevisioncomputers.com"
        uid="uid-new"
        onBootstrapAdmin={onBootstrap}
      />,
    );
    expect(screen.getByText(/Waiting for Admin Role Provisioning/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Initialize First Admin/i }));
    expect(onBootstrap).toHaveBeenCalledTimes(1);
  });

  it('shows downloadable media asset link inside Post by hand when a post has mediaUrls', () => {
    const first = render(<App />);
    const savedRaw = window.localStorage.getItem('brand-studio:local-state:v5');
    first.unmount();
    const parsed = JSON.parse(savedRaw || '{}');
    parsed.posts = [
      {
        ...parsed.posts[0],
        id: 'post-media-test',
        brandId: 'futurevision',
        status: 'manual_queue',
        title: 'Uploaded Reel With Trending Audio',
        mediaUrls: ['https://firebasestorage.googleapis.com/v0/b/demo/o/reel.mp4'],
      },
      ...(parsed.posts || []),
    ];
    window.localStorage.setItem('brand-studio:local-state:v5', JSON.stringify(parsed));

    render(<App />);
    const nav = getSidebarNav();
    fireEvent.click(within(nav).getByRole('button', { name: /^Post by hand/i }));
    const downloadLink = screen.getByRole('link', { name: /Download video\/image/i });
    expect(downloadLink).toHaveAttribute('href', 'https://firebasestorage.googleapis.com/v0/b/demo/o/reel.mp4');
  });

  it('configures Local LLM CLI Bridge inside Settings -> System with Codex, Claude, and Gemini options', () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /4\. Team & Integrations/i }));
    fireEvent.click(screen.getByRole('tab', { name: /System & PC Bridge/i }));
    expect(screen.getByText(/Local LLM CLI Bridge/i)).toBeInTheDocument();
    expect(screen.getByText(/npm run cli-bridge/i)).toBeInTheDocument();
    const providerSelect = screen.getByLabelText(/^Local AI CLI Provider$/i) as HTMLSelectElement;
    const values = Array.from(providerSelect.options).map((o) => o.value);
    expect(values).toEqual(['auto', 'codex', 'claude', 'gemini']);
    fireEvent.change(providerSelect, { target: { value: 'claude' } });
    expect(providerSelect.value).toBe('claude');
    expect(screen.getByRole('button', { name: /Save & test bridge/i })).toBeInTheDocument();
  });

  it('supports team invite drawer, role editing, Shopify webhook in Settings -> Shopify, and pause confirm', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /4\. Team & Integrations/i }));

    fireEvent.click(screen.getByRole('button', { name: /Invite member/i }));
    fireEvent.change(screen.getByPlaceholderText(/Full Name/i), { target: { value: 'Meera Desai' } });
    fireEvent.change(screen.getByPlaceholderText(/Email Address/i), { target: { value: 'meera@akruti.in' } });
    fireEvent.change(screen.getByLabelText(/Role for Akruti Sarees/i), { target: { value: 'brand_manager' } });
    fireEvent.submit(screen.getByRole('button', { name: /Add member & prepare invite/i }).closest('form')!);

    expect(await screen.findByText(/meera@akruti\.in.*is ready/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy Sign-In URL/i })).toBeInTheDocument();

    const editButtons = screen.getAllByRole('button', { name: /^Edit$/i });
    fireEvent.click(editButtons[editButtons.length - 1]);
    expect(screen.getByRole('button', { name: /Save member roles/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close drawer/i }));

    // Shopify webhook setup lives under Team & Integrations -> Shopify Sync for Shopify brands (Akruti)
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'akruti-sarees' } });
    fireEvent.click(screen.getByRole('tab', { name: /Shopify Sync/i }));
    expect(screen.getByText(/Shopify product sync — Akruti Sarees/i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Shopify Webhook Signing Secret/i), {
      target: { value: 'shpss_demo_secret_9876' },
    });
    fireEvent.submit(screen.getByRole('button', { name: /Save Shopify secret/i }).closest('form')!);
    expect(await screen.findByText(/Active \(••••9876\)/i)).toBeInTheDocument();

    // NerdIT auto-publishing toggle is ACTIVE (complete auto-post setup)
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'nerdit' } });
    fireEvent.click(screen.getByRole('tab', { name: /1\. Accounts & Keys/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Social Accounts/i }));
    expect(screen.getByRole('button', { name: /Auto-Publishing: ACTIVE/i })).toBeInTheDocument();
  });

  it('generates monthly report snapshots in Results and saves client report emails in Settings -> Report emails', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Results/i }));
    expect(screen.getByText(/Performance & best time insight/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /More report actions/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Save this month’s report$/i }));
    expect((await screen.findAllByText(/Saved monthly report snapshot for/i)).length).toBeGreaterThan(0);

    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /3\. Reports & Alerts/i }));
    fireEvent.change(screen.getByPlaceholderText(/owner@brand\.com/i), {
      target: { value: 'owner@akrutiwholesale.com, marketing@akrutiwholesale.com' },
    });
    fireEvent.submit(screen.getByRole('button', { name: /Save report email settings/i }).closest('form')!);
    expect(await screen.findByText(/Saved 2 client report email/i)).toBeInTheDocument();
  });

  it('renders public Link-in-Bio mini-site at /b/shaurya-creation without login and uses "Send enquiry"', async () => {
    render(<App initialPathname="/b/shaurya-creation" />);
    expect(screen.getByRole('heading', { name: /Shaurya Creation — Designer Ethnic Wear/i })).toBeInTheDocument();
    expect(screen.getByText(/Haldi & Mehendi Festive Edit/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Your Name/i), { target: { value: 'Kavita Shah' } });
    fireEvent.change(screen.getByPlaceholderText(/WhatsApp Number or Email/i), { target: { value: '+91 98989 11223' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send enquiry$/i }));
    expect(await screen.findByText(/Thanks Kavita Shah! Your enquiry has been sent to Shaurya Creation/i)).toBeInTheDocument();
  });

  it('blocks unpublished brand bio pages like /b/nerdit when Publish page is OFF', () => {
    render(<App initialPathname="/b/nerdit" />);
    expect(screen.getByRole('heading', { name: /Page Not Found/i })).toBeInTheDocument();
  });

  it('configures Website for articles in Settings and displays Google Business Profile checklist in Post by hand', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Website for articles/i }));

    expect(screen.getByText(/Website for articles — Future Vision Computers Institute/i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/futurevision\/website/i), { target: { value: 'fv-org/fv-site' } });
    fireEvent.change(screen.getByPlaceholderText(/Paste GitHub token \(github_pat_/i), { target: { value: 'github_pat_demo_9999' } });
    fireEvent.submit(screen.getByRole('button', { name: /Save website connector/i }).closest('form')!);
    expect(await screen.findByText(/Saved github_pages website connector/i)).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /^Post by hand/i }));
    expect(screen.getByText(/Google Business Profile — Branch Checklist/i)).toBeInTheDocument();
    expect(screen.getByText(/Resets every Monday/i)).toBeInTheDocument();
    expect(screen.getByText(/Future Vision Computers Institute — Vesu/i)).toBeInTheDocument();
    expect(screen.getByText(/Future Vision Computers Institute — Citylight/i)).toBeInTheDocument();
    expect(screen.getByText(/Future Vision Computers Institute — Pal/i)).toBeInTheDocument();
  });

  it('strips nested and top-level undefined keys before Firestore writes', () => {
    const cleaned = stripUndefined({
      code: 'sc-123',
      postId: undefined,
      whatsappPhone: undefined,
      nested: { a: 1, b: undefined },
      arr: [{ x: 'ok', y: undefined }],
    });
    expect(cleaned).toEqual({
      code: 'sc-123',
      nested: { a: 1 },
      arr: [{ x: 'ok' }],
    });
    expect('postId' in cleaned).toBe(false);
  });

  it('shows Calendar detail drawer, target social badges, live view link, and skip confirmation/restore', async () => {
    const first = render(<App />);
    const savedRaw = window.localStorage.getItem('brand-studio:local-state:v5');
    first.unmount();
    const parsed = JSON.parse(savedRaw || '{}');
    parsed.posts = [
      {
        ...parsed.posts[0],
        id: 'post-preview-pending',
        brandId: 'futurevision',
        status: 'pending',
        format: 'feed',
        title: 'Visual Approval Test Post',
        platforms: ['instagram', 'facebook'],
        mediaUrls: ['https://cdn.test/preview-pilot.png'],
        instagramCaption: 'Preview caption #Surat',
        results: {},
      },
      {
        ...parsed.posts[0],
        id: 'post-posted-link',
        brandId: 'futurevision',
        status: 'posted',
        format: 'reel',
        title: 'Published Reel With Live Link',
        platforms: ['youtube'],
        mediaUrls: ['https://cdn.test/reel.mp4'],
        results: {
          youtube: { status: 'posted', postId: 'yt_short_99', at: '2026-12-09T12:00:00Z' },
        },
      },
    ];
    window.localStorage.setItem('brand-studio:local-state:v5', JSON.stringify(parsed));

    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));

    // Focus mode hides already posted items by default
    expect(screen.queryByText(/Published Reel With Live Link/i)).not.toBeInTheDocument();
    expect(screen.getByAltText(/Visual Approval Test Post/i)).toHaveAttribute('src', 'https://cdn.test/preview-pilot.png');
    const detailBtns = screen.getAllByRole('button', { name: /Open details/i });
    fireEvent.click(detailBtns[0]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Skip via More menu -> Confirm dialog -> Restore
    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    fireEvent.click(screen.getByRole('button', { name: /Skip post/i }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Yes, skip post/i }));

    fireEvent.click(screen.getByRole('tab', { name: /^Skipped/i }));
    const restoreBtn = await screen.findByRole('button', { name: /^Restore$/i });
    fireEvent.click(restoreBtn);
    expect(screen.queryByRole('button', { name: /^Restore$/i })).not.toBeInTheDocument();

    // Switch to Already posted to see published items and live view links
    fireEvent.click(screen.getByRole('tab', { name: /^Already posted/i }));
    const liveViewLink = screen.getByRole('link', { name: /View/i });
    expect(liveViewLink).toHaveAttribute('href', 'https://www.youtube.com/shorts/yt_short_99');
  });

  it('saves 4-step New post datetime-local schedules normalized from India (+05:30) offset', () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^New post$/i }));

    // Step 1
    fireEvent.change(screen.getByPlaceholderText(/Bridal Katan Silk Drop/i), {
      target: { value: 'IST Schedule Normalized Post' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    // Step 2 -> Step 3
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    const dtInput = screen.getByLabelText(/^Proposed Date & Time$/i);
    fireEvent.change(dtInput, { target: { value: '2026-12-10T11:30' } });
    // Step 3 -> Step 4
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    const checkboxes = screen.getAllByRole('checkbox');
    checkboxes.forEach((box) => {
      if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    });
    fireEvent.click(screen.getByRole('button', { name: /^Send for approval$/i }));

    const stored = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
    const created = (stored.posts || []).find((p: { title?: string }) => p.title === 'IST Schedule Normalized Post');
    expect(created).toBeDefined();
    expect(created.scheduledAt).toBe('2026-12-10T06:00:00.000Z');
    // Owner 2026-12-14: a post written in New post is marked as written by hand.
    expect(created.generatedBy).toBe('manual');
  });

  it('imports a Studio plugin social-pack.json + media folder via Import posts from file modal', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Import posts from file$/i }));

    expect(screen.getByRole('dialog', { name: /Import Studio Plugin Pack/i })).toBeInTheDocument();

    const jsonFile = new File(
      [
        JSON.stringify({
          brandId: 'futurevision',
          packId: 'fv-pack-test',
          templateSource: 'canva:DAHdNyhGnuk',
          posts: [
            {
              title: 'Pack Imported Cohort Post',
              format: 'feed',
              platforms: ['instagram', 'facebook'],
              instagramCaption: 'Build Python & AI agents in Surat.\n#FutureVisionComputers',
              mediaFiles: ['media/cohort.png'],
              scheduledAt: '2026-12-11T19:00',
              checkedChecklistIds: ['fv-post-canva', 'fv-post-logo', 'fv-post-font', 'fb-url'],
            },
          ],
        }),
      ],
      'social-pack.json',
      { type: 'application/json' },
    );
    const imgFile = new File([new Uint8Array([137, 80, 78, 71])], 'cohort.png', { type: 'image/png' });

    const fileInput = screen.getByLabelText(/Or Pick JSON \+ Media Files/i);
    fireEvent.change(fileInput, { target: { files: [jsonFile, imgFile] } });

    expect(await screen.findByText(/Pack Imported Cohort Post/i)).toBeInTheDocument();
    expect(screen.getByText(/Ready \(Pending Approval\)/i)).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /Upload Media & Propose 1 Post/i });
    fireEvent.click(submitBtn);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Pack Imported Cohort Post/i })).toBeInTheDocument();
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
      const imported = (stored.posts || []).find((p: { title?: string }) => p.title === 'Pack Imported Cohort Post');
      expect(imported).toBeDefined();
      expect(imported.status).toBe('pending');
      expect(imported.scheduledAt).toBe('2026-12-11T13:30:00.000Z');
      expect(imported.mediaUrls.length).toBe(1);
      expect(imported.generatedBy).toBe('plugin_pack');
    });
  });

  it('edits an existing Calendar post in 4-step New post wizard and auto-fills Reel manual audio cue', async () => {
    const first = render(<App />);
    const savedRaw = window.localStorage.getItem('brand-studio:local-state:v5');
    first.unmount();
    const parsed = JSON.parse(savedRaw || '{}');
    parsed.posts = [
      {
        ...parsed.posts[0],
        id: 'post-edit-flow',
        brandId: 'shaurya-creation',
        status: 'pending',
        format: 'carousel',
        title: 'Original Shaurya Kurti Drop',
        platforms: ['instagram', 'facebook'],
        instagramCaption: 'Original caption — DM to Order #ShauryaCreation',
        facebookText: 'Original Facebook copy',
        trackedLinkCode: 'sc-wa',
        scheduledAt: '2026-12-10T13:30:00.000Z',
        mediaUrls: ['https://cdn.test/kurti-slide-1.png'],
        checkedChecklistIds: ['sc-real-photo', 'sc-cta'],
        results: {},
      },
    ];
    window.localStorage.setItem('brand-studio:local-state:v5', JSON.stringify(parsed));

    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'shaurya-creation' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));

    fireEvent.click(screen.getByRole('button', { name: /Open details/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));

    expect(screen.getByRole('heading', { name: /Edit Post — Shaurya Creation/i })).toBeInTheDocument();
    expect((screen.getByPlaceholderText(/Bridal Katan Silk Drop/i) as HTMLInputElement).value).toBe(
      'Original Shaurya Kurti Drop',
    );
    fireEvent.change(screen.getByPlaceholderText(/Bridal Katan Silk Drop/i), {
      target: { value: 'Updated Shaurya Kurti Drop' },
    });

    // Step 2: Caption & existing media
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(screen.getByText(/1 existing media asset\(s\) attached/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Instagram Caption/i), {
      target: { value: 'Updated festive caption — WhatsApp to Order #ShauryaCreation' },
    });

    // Step 3: Schedule
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    const dtInput = screen.getByLabelText(/^Proposed Date & Time$/i) as HTMLInputElement;
    expect(dtInput.value).toBe('2026-12-10T19:00');
    fireEvent.change(dtInput, { target: { value: '2026-12-12T13:00' } });

    // Step 4: Save
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Changes & Return to Queue/i }));

    expect(await screen.findByRole('button', { name: /Updated Shaurya Kurti Drop/i })).toBeInTheDocument();
    const storedAfterEdit = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
    const updated = (storedAfterEdit.posts || []).find((p: { id?: string }) => p.id === 'post-edit-flow');
    expect(updated.title).toBe('Updated Shaurya Kurti Drop');
    expect(updated.instagramCaption).toContain('Updated festive caption');
    expect(updated.scheduledAt).toBe('2026-12-12T07:30:00.000Z');
    expect(updated.mediaUrls).toEqual(['https://cdn.test/kurti-slide-1.png']);

    // Verify selecting Reel format auto-fills manual audio cue on Step 3
    fireEvent.click(within(nav).getByRole('button', { name: /^New post$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Bridal Katan Silk Drop/i), { target: { value: 'Reel Test' } });
    fireEvent.change(screen.getByLabelText(/^Format$/i), { target: { value: 'reel' } });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    const audioInput = screen.getByPlaceholderText(/Music \/ Audio cue for Poster/i) as HTMLInputElement;
    expect(audioInput.value).toContain('Trending Instagram Reels audio');
  });

  it('routes a pending Reel to Post by hand and lets Poster update audio cue', async () => {
    const first = render(<App />);
    const savedRaw = window.localStorage.getItem('brand-studio:local-state:v5');
    first.unmount();
    const parsed = JSON.parse(savedRaw || '{}');
    parsed.posts = [
      {
        ...parsed.posts[0],
        id: 'reel-no-cue',
        brandId: 'shaurya-creation',
        status: 'pending',
        format: 'reel',
        title: 'Shaurya Reel Missing Cue',
        platforms: ['instagram', 'facebook'],
        requiresManualPost: false,
        manualMusicCue: undefined,
        mediaUrls: ['https://cdn.test/reel.mp4'],
        scheduledAt: '2026-12-10T07:30:00.000Z',
        results: {},
      },
    ];
    window.localStorage.setItem('brand-studio:local-state:v5', JSON.stringify(parsed));

    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'shaurya-creation' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));

    fireEvent.click(screen.getByRole('button', { name: /Open details/i }));
    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    const manualButtons = screen.getAllByRole('button', { name: /^Approve, post by hand$/i });
    fireEvent.click(manualButtons[manualButtons.length - 1]);

    fireEvent.click(await screen.findByRole('button', { name: /Open Post by hand/i }));
    expect(screen.getByText(/Preview Reel with Test Music Track/i)).toBeInTheDocument();
    const cueInput = screen.getByLabelText(/Music \/ Audio cue for Shaurya Reel Missing Cue/i);
    fireEvent.change(cueInput, { target: { value: 'Kesariya Lo-Fi — Instagram Reels Audio' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Audio Cue/i }));

    const storedAfterCue = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
    const queuedReel = (storedAfterCue.posts || []).find((p: { id?: string }) => p.id === 'reel-no-cue');
    expect(queuedReel.manualMusicCue).toBe('Kesariya Lo-Fi — Instagram Reels Audio');
  });

  it('supports (i) InfoTip popovers, Help icon toggle, searchable Help page, and Calendar Month/Week switch', () => {
    render(<App />);

    // Open an (i) InfoTip popover
    const infoBtn = screen.getByRole('button', { name: /What is Brand switcher\?/i });
    fireEvent.click(infoBtn);
    expect(screen.getByRole('dialog', { name: /Brand switcher/i })).toBeInTheDocument();

    // Toggle "Show (i) help icons" off in Account menu
    fireEvent.click(screen.getByRole('button', { name: /Account & help preferences/i }));
    const toggle = screen.getByLabelText(/Show \(i\) help icons/i);
    fireEvent.click(toggle);
    expect(screen.queryByRole('button', { name: /What is Brand switcher\?/i })).not.toBeInTheDocument();

    // Open searchable Help page
    fireEvent.click(screen.getByRole('button', { name: /Help & guides/i }));
    expect(screen.getByRole('heading', { name: /Help & Plain-English Guides/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Search help topics/i), { target: { value: 'Instagram' } });
    expect(screen.getByText(/Connect social account/i)).toBeInTheDocument();

    // Social Posts Month & Week view switch
    const nav = getSidebarNav();
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Month$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Week$/i }));
    expect(screen.getAllByText(/Open slot/i).length).toBeGreaterThan(0);
  });

  it('configures Google Drive & Sheets automation, backs up media, syncs Sheets in Results, and auto-generates posts & article', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /4\. Team & Integrations/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Google Sheets & Drive/i }));

    fireEvent.change(screen.getByPlaceholderText(/docs\.google\.com\/spreadsheets/i), {
      target: { value: 'https://docs.google.com/spreadsheets/d/1SheetDemoABC/edit' },
    });
    fireEvent.change(screen.getByPlaceholderText(/drive\.google\.com\/drive\/folders/i), {
      target: { value: 'https://drive.google.com/drive/folders/1DriveFolderXYZ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Google Workspace Config/i }));

    expect(await screen.findByText(/Saved Google Drive & Sheets automation/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Google Sheet/i })).toHaveAttribute(
      'href',
      'https://docs.google.com/spreadsheets/d/1SheetDemoABC/edit',
    );

    fireEvent.click(screen.getByRole('button', { name: /Sync to Google Sheets/i }));
    expect(await screen.findByText(/Synced \d+ report\(s\), \d+ post\(s\), and \d+ article\(s\) to Google Sheets/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Backup Media to Drive/i }));
    expect(await screen.findByText(/Backed up \d+ media asset\(s\) to Google Drive/i)).toBeInTheDocument();

    // Auto-generate posts + article from Social Posts modal
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    fireEvent.click(screen.getByRole('button', { name: /Auto-generate posts/i }));
    const genDialog = screen.getByRole('dialog', { name: /Auto-Generate Posts & Article/i });
    // Fix 53: no Cloud engine; with the CLI Bridge offline, Run is disabled and the window says why.
    expect(within(genDialog).queryByRole('button', { name: /Cloud/i })).not.toBeInTheDocument();
    expect(within(genDialog).getByRole('button', { name: /CLI Bridge/i })).toBeInTheDocument();
    expect(within(genDialog).getByRole('button', { name: /Plugin pack/i })).toBeInTheDocument();
    expect(within(genDialog).getByRole('button', { name: /Generate & Queue for Approval/i })).toBeDisabled();
    expect(within(genDialog).getByText(/The CLI Bridge is offline\. It starts by itself when the owner's PC is logged in/i)).toBeInTheDocument();
    expect(within(genDialog).getByRole('button', { name: /Check again/i })).toBeInTheDocument();
    fireEvent.click(within(genDialog).getByRole('button', { name: /Close auto-generator/i }));

    // Sync to Google Sheets button also available in Leads & ROI -> Results -> More
    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Results/i }));
    fireEvent.click(screen.getByRole('button', { name: /More report actions/i }));
    fireEvent.click(screen.getByRole('button', { name: /Sync all data to Google Sheets/i }));
    expect((await screen.findAllByText(/Synced \d+ report\(s\)/i)).length).toBeGreaterThan(0);
  });

  it('allows clicking visual date/time pickers in New post and Brand Settings without typing', () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^New post$/i }));

    fireEvent.change(screen.getByPlaceholderText(/Bridal Katan Silk Drop/i), {
      target: { value: 'Visual Date Picker Test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    fireEvent.change(screen.getByLabelText(/^Select publish date$/i), { target: { value: '2026-12-15' } });
    fireEvent.change(screen.getByLabelText(/^Select publish time$/i), { target: { value: '18:30' } });
    expect((screen.getByLabelText(/^Proposed Date & Time$/i) as HTMLInputElement).value).toBe('2026-12-15T18:30');

    // Open in-page visual Calendar grid & Clock picker without relying on native OS popups
    fireEvent.click(screen.getByRole('button', { name: /Open calendar grid/i }));
    fireEvent.click(screen.getByRole('button', { name: /^18$/ }));
    fireEvent.click(screen.getByRole('button', { name: /Open clock time selector/i }));
    fireEvent.click(screen.getByRole('button', { name: /^7 PM$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^:30$/i }));
    expect((screen.getByLabelText(/^Proposed Date & Time$/i) as HTMLInputElement).value).toBe('2026-12-18T19:30');

    // Also verify Brand Settings TimeSlotsPicker lets users click preset time pills
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /2\. Brand Look & Schedule/i }));
    fireEvent.click(screen.getByRole('button', { name: /2\. Days & Posting Times/i }));
    fireEvent.click(screen.getByRole('button', { name: /^\+ 18:30$/i }));
    expect(screen.getByRole('button', { name: /Remove 18:30 IST/i })).toBeInTheDocument();
  });

  it('the bio page "live" switch saves at once and stays changed after leaving the page (fix 54)', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Bio & Links/i }));
    const wasLive = Boolean(screen.queryByText('Page is live'));
    const form = screen.getByText('Bio page visibility').closest('form') as HTMLFormElement;
    fireEvent.click(within(form).getAllByRole('checkbox')[0]);
    // Saved the moment it changes, without pressing "Save bio page".
    expect(await screen.findByText(wasLive ? /Page hidden: .* shows Page Not Found/i : /Page is live at/i)).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Bio & Links/i }));
    expect(screen.getByText(wasLive ? 'Page is hidden' : 'Page is live')).toBeInTheDocument();
    // Other fields still save with the button, and an unsaved change is shown.
    expect(screen.queryByText(/Unsaved changes/i)).not.toBeInTheDocument();
    const form2 = screen.getByText('Bio page visibility').closest('form') as HTMLFormElement;
    fireEvent.change(within(form2).getAllByRole('textbox')[0], { target: { value: 'A new headline' } });
    expect(screen.getByText(/Unsaved changes: press "Save bio page"/i)).toBeInTheDocument();
  });

  it('a new article without a cover queues its own Canva cover job, once (fix 53)', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Articles/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /New article/i })[0]);
    fireEvent.change(screen.getByPlaceholderText(/Write article headline/i), { target: { value: 'Cover Job Test Guide' } });
    fireEvent.change(screen.getByPlaceholderText(/Write or paste Markdown/i), { target: { value: '# Cover Job Test Guide\n\nBody.' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit article for approval/i }));
    expect(await screen.findByText(/Submitted article "Cover Job Test Guide"/i)).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    expect(await screen.findAllByText('16:9 Canva Blog Cover: Cover Job Test Guide')).toHaveLength(1);
  });

  it('offers each brand only its article sites: no Telegraph or Medium, developer sites for tech brands only (fix 26)', () => {
    render(<App />);
    const nav = getSidebarNav();
    const siteOptions = () =>
      Array.from((screen.getByLabelText(/Cross-post target platform/i) as HTMLSelectElement).options).map((o) => o.value);
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'nerdit' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Website for articles/i }));
    expect(siteOptions()).toEqual(expect.arrayContaining(['hashnode', 'devto', 'gist', 'wordpress']));
    expect(siteOptions()).not.toContain('telegraph');
    expect(siteOptions()).not.toContain('medium');

    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'akruti-sarees' } });
    fireEvent.click(screen.getByRole('tab', { name: /Website for articles/i }));
    expect(siteOptions()).toEqual(expect.arrayContaining(['wordpress', 'blogger', 'tumblr']));
    for (const t of ['hashnode', 'devto', 'gist', 'telegraph', 'medium']) expect(siteOptions()).not.toContain(t);
  });

  it('configures Auto Cross-Posting in Settings and cross-posts articles to Hashnode + creates social teaser', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'nerdit' } });

    // Configure Hashnode cross-posting in Accounts & Settings -> Website for articles
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Website for articles/i }));

    fireEvent.change(screen.getByLabelText(/Cross-post target platform/i), { target: { value: 'hashnode' } });
    // Fix 52: each site row uses the shared account unless the brand connects its own.
    const accountSelect = screen.getByLabelText(/Account for this site/i) as HTMLSelectElement;
    expect(accountSelect.value).toBe('shared');
    expect(screen.getByText(/Posts use the shared account/i)).toBeInTheDocument();
    fireEvent.change(accountSelect, { target: { value: 'own' } });
    expect(screen.getByText(/Posts use this brand's own account/i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/64f1c/i), { target: { value: 'pub-nerdit-1' } });
    fireEvent.change(screen.getByPlaceholderText(/Hashnode Personal Access Token/i), { target: { value: 'hn_tok_1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Hashnode cross-post settings/i }));
    expect(await screen.findByText(/Hashnode:\s*Connected.*own account/i)).toBeInTheDocument();

    // Open Articles: no copies before the article is live (fix 44); publishing (live at once in the local demo)
    // posts the Hashnode copy, then the social teaser can be made.
    fireEvent.click(within(nav).getByRole('button', { name: /^Articles/i }));
    expect(screen.queryByRole('button', { name: /Cross-post all API sites/i })).not.toBeInTheDocument();
    expect(screen.getAllByText(/Copies start after the article is live/i).length).toBeGreaterThan(0);
    // Fix 53: no cover yet, so it waits for pictures: approving and publishing are refused.
    expect(screen.getAllByText(/Waiting for pictures/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: /^Approve$/i })[0]);
    expect(await screen.findByText('Add the cover and at least 2 pictures first')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Send draft to NERDIT/i })[0]);
    await waitFor(() => expect(screen.queryByText(/Sent to NERDIT as a draft/i)).not.toBeInTheDocument());
    // "Make cover" queues the cover-only Canva job; a second press does not queue another.
    fireEvent.click(screen.getAllByRole('button', { name: /^Make cover$/i })[0]);
    expect(await screen.findByText(/Queued the Canva cover/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Cover queued/i })[0]).toBeDisabled();
    fireEvent.click(screen.getAllByRole('button', { name: /Edit & images/i })[0]);
    fireEvent.change(screen.getByLabelText(/Cover image URL/i), {
      target: { value: 'https://cdn.nerdit.in/covers/fastapi-cover.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save article changes/i }));
    expect(screen.queryByText(/Waiting for pictures/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Send draft to NERDIT/i })[0]);
    expect(await screen.findByText(/Sent to NERDIT as a draft/i)).toBeInTheDocument();
    // Publishing moves it to Already posted (Live); click that tab to view live copies & preview
    fireEvent.click(screen.getByRole('tab', { name: /Already posted \(Live\)/i }));
    expect(screen.getAllByRole('button', { name: /Cross-post all API sites/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/✓ Posted/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: /Create social teaser/i })[0]);
    expect(await screen.findByText(/Added social teaser/i)).toBeInTheDocument();

    // Edit & images: attach 16:9 cover image + body illustration diagram and preview both website & cross-post teaser
    fireEvent.click(screen.getAllByRole('button', { name: /Edit & images/i })[0]);
    fireEvent.change(screen.getByLabelText(/Cover image URL/i), {
      target: { value: 'https://cdn.nerdit.in/covers/roadmap-cover.png' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Image caption \/ alt text/i), {
      target: { value: 'Agent Workflow Flowchart' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Paste image HTTPS URL/i), {
      target: { value: 'https://cdn.nerdit.in/diagrams/workflow.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Insert image URL into Markdown/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save article changes/i }));

    expect(screen.getAllByText(/Cover ✓/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: /^Preview$/i })[0]);
    const dialog = screen.getByRole('dialog', { name: /Article Preview:/i });
    expect(within(dialog).getByAltText(/Agent Workflow Flowchart/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Cross-post teaser/i }));
    expect(within(dialog).getByText(/Cross-post teaser sent to WordPress/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Close preview/i }));

    // Fix 53: the cloud daily-article button is gone (the PC writer writes it); GitHub cross-post trigger stays.
    expect(screen.queryByRole('button', { name: /Generate Today's Scheduled Article/i })).not.toBeInTheDocument();
    // Write with AI stays clickable while the bridge is offline and says why nothing was written.
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit & images$/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Write with AI \(Offline\)/i }));
    expect(screen.getByText(/The CLI Bridge is offline\. It starts by itself/i)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: /Auto-Daily & PC Tools/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run GitHub Cross-Post/i }));
    expect(await screen.findByText(/Dispatched futurevisioncomputers\/nerdit-cloud-poster workflows/i)).toBeInTheDocument();

    // Daily Auto-Post generator in Social Posts + Zero-Token Sheet provision in Settings -> Google
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    expect(screen.getByText(/Auto-Publishing LIVE/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Generate Today's Scheduled Post/i }));
    expect(await screen.findByText(/scheduled for approval/i)).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /4\. Team & Integrations/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Google Sheets & Drive/i }));
    fireEvent.click(screen.getByRole('button', { name: /Auto-Create & Connect Sheet/i }));
    expect(await screen.findByText(/Created & connected Google Sheet for NERDIT/i)).toBeInTheDocument();
  }, 20_000);

  it('supports Comment-to-DM rules in Brand Settings, SEO keyword + First Comment + Collabs in Composer, and Reward Rankings', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });

    // 1. Add Comment-to-DM keyword rule in Brand Look & Schedule -> 3. Reels, Channels & Safety
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /2\. Brand Look & Schedule/i }));
    fireEvent.click(screen.getByRole('button', { name: /3\. Reels, Channels & Safety/i }));
    fireEvent.click(screen.getByRole('button', { name: /Test IG DM Permissions/i }));
    expect((await screen.findAllByText(/Verified Instagram comments & DM permissions/i)).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText(/New comment DM keyword/i), { target: { value: 'PYTHON' } });
    fireEvent.change(screen.getByLabelText(/Private DM message text/i), { target: { value: 'Here is our syllabus: {{link}}' } });
    fireEvent.click(screen.getByRole('button', { name: /\+ Add DM keyword/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Save brand rules$/i }));
    expect(screen.getByText('PYTHON')).toBeInTheDocument();

    // Verify Fix 10: Festivals & Shopify form starts empty (untouched submit creates no post)
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'akruti-sarees' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    fireEvent.click(screen.getByRole('button', { name: /Seasonal & Products/i }));
    expect((screen.getByPlaceholderText(/Royal Maroon Katan Silk Saree/i) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Create draft from product/i }));
    expect(screen.queryByText(/Created draft from/i)).not.toBeInTheDocument();

    // 2. Composer SEO keyword, Collaborators, First comment CTA
    fireEvent.click(within(nav).getByRole('button', { name: /^New post$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Bridal Katan Silk Drop/i), { target: { value: 'Surat Python Growth Post' } });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    fireEvent.change(screen.getByLabelText(/^Search Keyword$/i), { target: { value: 'computer classes in Surat' } });
    fireEvent.change(screen.getByLabelText(/^Instagram Collaborators$/i), { target: { value: 'nerdit.in' } });
    fireEvent.change(screen.getByLabelText(/^First Comment$/i), { target: { value: 'Syllabus here: https://fv-brand-studio.web.app/l/fv-py-ig' } });
    expect(screen.getByText(/Collab: @nerdit\.in/i)).toBeInTheDocument();
    expect(screen.getByText(/SEO: computer classes in Surat/i)).toBeInTheDocument();
  });

  it('supports Calendar search/format filters, API-only PR backlinks, 7/30/90d Funnel + Newsletter Hub, and GoDaddy SMTP settings', async () => {
    render(<App />);
    const nav = getSidebarNav();
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'nerdit' } });

    // 1. Social Posts multi-filter & Reels only check
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    expect(screen.getByLabelText(/Search posts/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Filter by format/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Reels only$/i })).toBeInTheDocument();

    // 2. Articles multi-filter & API targets (GitHub Gist)
    fireEvent.click(within(nav).getByRole('button', { name: /^Articles/i }));
    expect(screen.getByLabelText(/Filter by article type/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Filter by media readiness/i)).toBeInTheDocument();
    expect(screen.queryByText(/Telegraph/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Medium/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/GitHub Gist/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Browser Kit/i)).not.toBeInTheDocument();

    // 3. Reports inside Leads & ROI shows 7/30/90d Funnel, AI Referrer box, CSV/HTML Export & Domain Newsletter Composer
    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Results/i }));
    expect(screen.getByText(/AI Search Referrals/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^7d$/i }));
    expect(screen.getByLabelText(/Add or import subscriber emails/i)).toBeInTheDocument();
    // Fix 30: adding subscribers needs the consent tick.
    const addSubs = screen.getByRole('button', { name: /Add Subscribers/i });
    expect(addSubs).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/These people agreed to get email from/i));
    expect(addSubs).toBeEnabled();
    expect(screen.getByLabelText(/Campaign subject/i)).toBeInTheDocument();

    // 4. Settings shows GoDaddy SMTP option, System & Ads under Team & Integrations
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /3\. Reports & Alerts/i }));
    expect(screen.getAllByText(/GoDaddy Domain SMTP/i).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Most mails a day/i)).toHaveValue(200);
    fireEvent.click(screen.getByRole('tab', { name: /4\. Team & Integrations/i }));
    fireEvent.click(screen.getByRole('tab', { name: /System & PC Bridge/i }));
    expect(screen.getByText(/Writing: on the PC only/i)).toBeInTheDocument();
    expect(screen.queryByText(/NVIDIA NIM/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Ads & Tracking/i }));
    fireEvent.change(screen.getByLabelText(/^Meta Ad Account ID$/i), { target: { value: 'act_55501' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Ads & Tracking settings/i }));
    expect(await screen.findByText(/Saved Ads & Tracking config/i)).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Results/i }));
    fireEvent.click(screen.getByRole('button', { name: /Audit Website Tracking/i }));
    expect(await screen.findByText(/Grade B \(75%\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sync \d+d Ad Spend & ROAS/i }));
    expect(await screen.findByText(/Generic Awareness AdSet/i)).toBeInTheDocument();

    // 5. Articles supports Delete with re-confirm, Sync Site Stats & Email Site Report
    fireEvent.click(within(nav).getByRole('button', { name: /^Articles/i }));
    const pubBtns = screen.queryAllByRole('button', { name: /Send draft to NERDIT|Publish to website/i });
    if (pubBtns.length > 0 && screen.queryAllByRole('button', { name: /Sync Site Stats/i }).length === 0) {
      fireEvent.click(screen.getAllByRole('button', { name: /Edit & images/i })[0]);
      fireEvent.change(screen.getByLabelText(/Cover image URL/i), {
        target: { value: 'https://cdn.nerdit.in/covers/fastapi-cover.png' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Save article changes/i }));
      fireEvent.click(screen.getAllByRole('button', { name: /Send draft to NERDIT|Publish to website/i })[0]);
      fireEvent.click(screen.getByRole('tab', { name: /Already posted \(Live\)/i }));
      await screen.findAllByRole('button', { name: /Sync Site Stats/i });
    }
    expect(screen.getAllByRole('button', { name: /Sync Site Stats/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Email Site Report/i }).length).toBeGreaterThan(0);
    const deleteArtBtns = screen.getAllByRole('button', { name: /^Delete$/i });
    fireEvent.click(deleteArtBtns[0]);
    expect(await screen.findByText(/Delete this article permanently\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Yes, delete article/i }));
    expect(await screen.findByText(/Deleted article/i)).toBeInTheDocument();

    // 6. Social Posts supports Delete with re-confirm for posts
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'all' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));
    const deletePostBtn = screen.getAllByRole('button', { name: /^Delete$/i })[0];
    fireEvent.click(deletePostBtn);
    expect(await screen.findByText(/Delete this post permanently\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Yes, delete post/i }));
    expect(await screen.findByText(/Deleted post/i)).toBeInTheDocument();
  });

  it('supports dual-mode WhatsApp integration: QR Scanner 4-part report + personal filter and Cloud API settings', async () => {
    render(<App />);
    const nav = getSidebarNav();
    const brandSelect = screen.getByLabelText(/Active brand/i);
    fireEvent.change(brandSelect, { target: { value: 'futurevision' } });

    fireEvent.click(within(nav).getByRole('button', { name: /^Leads & ROI/i }));
    fireEvent.click(screen.getByRole('tab', { name: /WhatsApp/i }));
    expect(screen.getByText(/1\. QR Scanner \(No Cloud API Needed\)/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. WhatsApp Cloud API \(Official Auto-Chatbot\)/i)).toBeInTheDocument();

    // Switch brand to QR Scanner (Read-Only Reports)
    fireEvent.click(screen.getByRole('button', { name: /Use QR Scanner \(Read-Only\)/i }));
    expect(await screen.findByText(/QR Scanner · Read-Only Reports/i)).toBeInTheDocument();

    // Paste mixed personal + business chats and verify 4-part report filters personal chat
    fireEvent.click(screen.getByRole('button', { name: /Paste Chats JSON/i }));
    const jsonBox = screen.getByPlaceholderText(/Priya Enq|"Python batch fee\?"/i);
    fireEvent.change(jsonBox, {
      target: {
        value: JSON.stringify([
          { phone: '919800000001', name: 'Mom', lastMessage: 'Dinner ready?', lastMessageBy: 'customer' },
          {
            phone: '919800000002',
            name: 'Priya Enq',
            lastMessage: 'What is the Python & AI batch fee at Vesu?',
            lastMessageBy: 'customer',
          },
          {
            phone: '919800000003',
            name: 'Rahul Student',
            lastMessage: 'Shared your timetable for 10 AM.',
            lastMessageBy: 'staff',
          },
        ]),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Build Report from Pasted Chats/i }));

    expect(await screen.findByText(/Work Done \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Pending Work \(1\)/i)).toBeInTheDocument();
    // Contacts stay folded until Show Contacts is pressed on each card.
    expect(screen.queryByText(/Priya Enq \(919800000002\)/i)).not.toBeInTheDocument();
    for (const button of screen.getAllByRole('button', { name: /Show Contacts \(1\)/i })) fireEvent.click(button);
    expect(screen.getByText(/Priya Enq \(919800000002\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Rahul Student \(919800000003\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Mom \(919800000001\)/i)).not.toBeInTheDocument();

    // Switch via Settings -> WhatsApp to Cloud API mode
    fireEvent.click(screen.getByRole('button', { name: /Switch Mode \/ Settings/i }));
    expect(await screen.findByText(/WhatsApp Integration — Future Vision Computers Institute/i)).toBeInTheDocument();
    expect(screen.getByText(/4-Step Follow-Up Templates/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^WhatsApp Cloud API/i }));
    expect(screen.getByText(/Meta WhatsApp Cloud API Credentials/i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. 1049000111222/i), {
      target: { value: '1049888777666' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save WhatsApp settings/i }));
    expect(await screen.findByText(/Saved WhatsApp \(cloud api\) settings/i)).toBeInTheDocument();

    // Generate Cloud MCP Token for Claude / Gemini / Codex
    fireEvent.click(screen.getByRole('button', { name: /Generate Brand MCP Token/i }));
    expect(await screen.findByText(/bs_mcp_demo_futurevision_local123456/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy Claude Custom Connector URL/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy Codex CLI config\.toml/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy Gemini settings\.json/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Open WhatsApp workspace/i }));
    expect(await screen.findByText(/Cloud API · Read, Reply & Chatbot/i)).toBeInTheDocument();
  });

  it('defaults Social Posts to Ready & Upcoming (hiding already posted) and filters Reels only + brand_manager self-serve settings', () => {
    const first = render(<App />);
    const savedRaw = window.localStorage.getItem('brand-studio:local-state:v5');
    first.unmount();
    const parsed = JSON.parse(savedRaw || '{}');
    parsed.posts = [
      ...(parsed.posts || []),
      {
        ...parsed.posts[0],
        id: 'post-already-live-nerdit',
        brandId: 'nerdit',
        title: 'Already Live FastAPI Tips',
        format: 'feed',
        platforms: ['instagram', 'linkedin'],
        instagramCaption: 'Already live post caption',
        mediaUrls: ['https://cdn.nerdit.in/fastapi-tip.png'],
        hashtags: ['#nerdit'],
        scheduledAt: '2026-12-09T09:30:00.000Z',
        status: 'posted',
        postedAt: '2026-12-09T09:35:00.000Z',
      },
      {
        ...parsed.posts[0],
        id: 'post-pending-feed-akruti',
        brandId: 'akruti-sarees',
        title: 'Upcoming Katan Picture Post',
        format: 'feed',
        platforms: ['instagram', 'facebook'],
        instagramCaption: 'Picture post caption',
        mediaUrls: ['https://cdn.akruti.in/katan.png'],
        hashtags: ['#akruti'],
        scheduledAt: '2026-12-16T09:30:00.000Z',
        status: 'pending',
      },
    ];
    window.localStorage.setItem('brand-studio:local-state:v5', JSON.stringify(parsed));

    render(<App />);
    const nav = getSidebarNav();
    const brandSelect = screen.getByLabelText(/Active brand/i);

    // NerdIT: Focus-first "Ready & Upcoming" hides already-posted items and offers quick history link
    fireEvent.change(brandSelect, { target: { value: 'nerdit' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Social Posts/i }));

    const readyTab = screen.getByRole('tab', { name: /Ready & Upcoming/i });
    expect(readyTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: /Already Live FastAPI Tips/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hiding 1 already posted · View history/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Hiding 1 already posted · View history/i }));
    expect(screen.getByRole('tab', { name: /Already posted/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Already Live FastAPI Tips/i })).toBeInTheDocument();

    // Akruti Sarees: 1-click "Reels only" multi-filter keeps Reel and hides regular Picture post
    fireEvent.click(screen.getByRole('tab', { name: /Ready & Upcoming/i }));
    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });
    expect(screen.getByRole('button', { name: /Upcoming Katan Picture Post/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Reels only$/i }));
    expect(screen.getByRole('button', { name: /Sample Reel: Katan Silk Bridal Drape/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upcoming Katan Picture Post/i })).not.toBeInTheDocument();

    // Brand Manager self-serve in Accounts & Settings -> 1. Accounts & Keys
    openRoleMenuAndSwitch('u-mixed');
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'akruti-sarees' } });
    fireEvent.click(within(nav).getByRole('button', { name: /^Accounts & Settings$/i }));
    expect(screen.getByRole('tab', { name: /1\. Accounts & Keys/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /^Website for articles/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^WhatsApp/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^Social Accounts/i }));
    expect(screen.getByText(/Auto-Publishing:/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Invite member/i })).not.toBeInTheDocument();
  });
});
