import '@testing-library/jest-dom/vitest';
import { SEED_USERS } from '@brand-studio/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import LoginScreen from '../src/components/LoginScreen';
import { buildBrandMediaStoragePath, resolveQueryMode, stripUndefined } from '../src/services/cloudStore';

describe('Brand Studio Graphical App', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('supports per-brand mixed roles (brand_manager on Akruti, poster on Shaurya) and blocks approval for brand_manager', () => {
    render(<App />);
    expect(screen.getByText(/CLI Bridge: Offline/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Team & Roles/i })).toBeInTheDocument();

    const userSelect = screen.getByLabelText(/Switch active user role/i);
    fireEvent.change(userSelect, { target: { value: 'u-mixed' } });

    expect(screen.queryByRole('button', { name: /Team & Roles/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Social Accounts/i })).not.toBeInTheDocument();

    const brandSelect = screen.getByLabelText(/Active brand/i) as HTMLSelectElement;
    const options = Array.from(brandSelect.options).map((o) => o.value);
    expect(options).toContain('akruti-sarees');
    expect(options).toContain('shaurya-creation');
    expect(options).not.toContain('nerdit');

    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });
    expect(screen.getByRole('button', { name: /Propose Post/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Poster Manual Queue/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));
    expect(screen.queryByRole('button', { name: /Approve/i })).not.toBeInTheDocument();

    fireEvent.change(brandSelect, { target: { value: 'shaurya-creation' } });
    expect(screen.getByRole('button', { name: /Poster Manual Queue/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Propose Post/i })).not.toBeInTheDocument();
  });

  it('supports Phase 2 ROI screens: Enquiry Inbox keyword detection, Link-in-Bio, and Festivals/Shopify', () => {
    render(<App />);
    const brandSelect = screen.getByLabelText(/Active brand/i);
    fireEvent.change(brandSelect, { target: { value: 'akruti-sarees' } });

    fireEvent.click(screen.getByRole('button', { name: /Enquiry Inbox/i }));
    fireEvent.change(screen.getByPlaceholderText(/Customer Name/i), { target: { value: 'Kavita' } });
    fireEvent.change(screen.getByPlaceholderText(/Phone \/ WhatsApp/i), { target: { value: '+91 98250 11111' } });
    fireEvent.change(screen.getByPlaceholderText(/Enquiry message/i), { target: { value: 'Share wholesale bridal price' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Enquiry/i }));
    expect(screen.getByText(/Kavita/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Link-in-Bio & Links/i }));
    expect(screen.getByText(/Hosted Link-in-Bio Mini-Site/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Festivals & Catalog/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Draft from Product/i }));
    expect(screen.getByRole('heading', { name: /New Arrival: Royal Maroon Katan Silk Saree/i })).toBeInTheDocument();
  });

  it('onboards a new brand and persists in localStorage', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Add Brand/i }));
    fireEvent.change(screen.getByPlaceholderText(/Vastra Heritage/i), { target: { value: 'Kala Silk House' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Brand/i }));

    expect(screen.getByRole('heading', { level: 1, name: /Kala Silk House/i })).toBeInTheDocument();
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

  it('shows downloadable media asset link inside Poster Manual Queue when a post has mediaUrls', () => {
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
    fireEvent.click(screen.getByRole('button', { name: /Poster Manual Queue/i }));
    const downloadLink = screen.getByRole('link', { name: /Download Media Asset/i });
    expect(downloadLink).toHaveAttribute('href', 'https://firebasestorage.googleapis.com/v0/b/demo/o/reel.mp4');
  });

  it('opens the Local LLM CLI Bridge config popover from TopBar with Codex, Claude, and Gemini options', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /CLI Bridge: Offline/i }));
    expect(screen.getByText(/Local LLM CLI Bridge/i)).toBeInTheDocument();
    expect(screen.getByText(/npm run cli-bridge/i)).toBeInTheDocument();
    const providerSelect = screen.getByLabelText(/Local AI CLI Provider/i) as HTMLSelectElement;
    const values = Array.from(providerSelect.options).map((o) => o.value);
    expect(values).toEqual(['auto', 'codex', 'claude', 'gemini']);
    fireEvent.change(providerSelect, { target: { value: 'claude' } });
    expect(providerSelect.value).toBe('claude');
    expect(screen.getByRole('button', { name: /Save & Test/i })).toBeInTheDocument();
  });

  it('supports team invite role editing, status toggling, and Shopify webhook setup UI', async () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /Team & Roles/i }));
    fireEvent.change(screen.getByPlaceholderText(/Full Name/i), { target: { value: 'Meera Desai' } });
    fireEvent.change(screen.getByPlaceholderText(/Email Address/i), { target: { value: 'meera@akruti.in' } });
    fireEvent.change(screen.getByLabelText(/Role for Akruti Sarees/i), { target: { value: 'brand_manager' } });
    fireEvent.submit(screen.getByRole('button', { name: /Add Member & Prepare Invite/i }).closest('form')!);

    expect(await screen.findByText(/meera@akruti\.in.*is provisioned/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy Sign-In URL/i })).toBeInTheDocument();

    const editButtons = screen.getAllByRole('button', { name: /Edit/i });
    fireEvent.click(editButtons[editButtons.length - 1]);
    expect(screen.getByRole('button', { name: /Save Member Roles/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancel Edit/i }));

    fireEvent.click(screen.getByRole('button', { name: /Festivals & Catalog/i }));
    expect(screen.getByText(/Live Shopify Webhook Setup/i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Shopify Webhook Signing Secret/i), {
      target: { value: 'shpss_demo_secret_9876' },
    });
    fireEvent.submit(screen.getByRole('button', { name: /Save Webhook Signing Secret/i }).closest('form')!);
    expect(await screen.findByText(/Secret Active \(••••9876\)/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'nerdit' } });
    fireEvent.click(screen.getByRole('button', { name: /Social Accounts/i }));
    expect(screen.getByRole('button', { name: /Auto-Publishing: PAUSED/i })).toBeInTheDocument();
  });

  it('generates monthly report snapshots and saves automated client email recipients in ReportsPage', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /ROI Reports/i }));

    expect(screen.getByText(/Meta & YouTube Performance \+ Rulebook Tuning/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Generate Monthly Snapshot/i }));
    expect(await screen.findByText(/Saved monthly report snapshot for/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/owner@brand\.com/i), {
      target: { value: 'owner@akrutiwholesale.com, marketing@akrutiwholesale.com' },
    });
    fireEvent.submit(screen.getByRole('button', { name: /Save Email Automation Settings/i }).closest('form')!);
    expect(await screen.findByText(/Saved 2 client report recipient\(s\)/i)).toBeInTheDocument();
  });

  it('renders public Link-in-Bio mini-site at /b/shaurya-creation without login and lets editors customize showcase items', async () => {
    render(<App initialPathname="/b/shaurya-creation" />);
    expect(screen.getByRole('heading', { name: /Shaurya Creation — Designer Ethnic Wear/i })).toBeInTheDocument();
    expect(screen.getByText(/Haldi & Mehendi Festive Edit/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Your Name/i), { target: { value: 'Kavita Shah' } });
    fireEvent.change(screen.getByPlaceholderText(/WhatsApp Number or Email/i), { target: { value: '+91 98989 11223' } });
    fireEvent.submit(screen.getByPlaceholderText(/Your Name/i).closest('form')!);
    expect(await screen.findByText(/Thanks Kavita Shah! Your enquiry has been sent to Shaurya Creation/i)).toBeInTheDocument();
  });

  it('blocks unpublished brand bio pages like /b/nerdit when Publish page is OFF', () => {
    render(<App initialPathname="/b/nerdit" />);
    expect(screen.getByRole('heading', { name: /Page Not Found/i })).toBeInTheDocument();
  });

  it('configures Website CMS connectors in ArticlesPage and displays Google Business Profile checklist in PosterQueuePage', async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(screen.getByRole('button', { name: /Articles Studio/i }));

    expect(screen.getByText(/Website CMS Connector — Future Vision Computers Institute/i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/futurevision\/website/i), { target: { value: 'fv-org/fv-site' } });
    fireEvent.change(screen.getByPlaceholderText(/github_pat_/i), { target: { value: 'github_pat_demo_9999' } });
    fireEvent.submit(screen.getByRole('button', { name: /Save CMS Connector/i }).closest('form')!);
    expect(await screen.findByText(/Saved github_pages website connector/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Poster Manual Queue/i }));
    expect(screen.getByText(/Google Business Profile — Manual Branch Checklist/i)).toBeInTheDocument();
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

  it('shows visual preview modal, target social badges with account handles, live view link, and restore from skipped in CalendarQueuePage', async () => {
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
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));

    expect(screen.getByAltText(/Visual Approval Test Post/i)).toHaveAttribute('src', 'https://cdn.test/preview-pilot.png');
    const previewBtns = screen.getAllByRole('button', { name: /Preview Post/i });
    fireEvent.click(previewBtns[0]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close preview/i }));

    const liveViewLink = screen.getByRole('link', { name: /View/i });
    expect(liveViewLink).toHaveAttribute('href', 'https://www.youtube.com/shorts/yt_short_99');

    // Skip and then Restore back to Pending
    const skipBtns = screen.getAllByRole('button', { name: /Skip/i });
    fireEvent.click(skipBtns[0]);
    const restoreBtn = await screen.findByRole('button', { name: /Restore to Pending/i });
    fireEvent.click(restoreBtn);
    expect(screen.queryByRole('button', { name: /Restore to Pending/i })).not.toBeInTheDocument();
  });

  it('saves Composer datetime-local schedules normalized from India (+05:30) offset', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(screen.getByRole('button', { name: /Propose Post/i }));

    fireEvent.change(screen.getByPlaceholderText(/Bridal Katan Silk Drop/i), {
      target: { value: 'IST Schedule Normalized Post' },
    });
    const checkboxes = screen.getAllByRole('checkbox');
    checkboxes.slice(0, 4).forEach((box) => {
      if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    });
    const dtInput = screen.getByLabelText(/Proposed Date & Time/i);
    fireEvent.change(dtInput, { target: { value: '2026-12-10T11:30' } });
    fireEvent.submit(dtInput.closest('form')!);

    const stored = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
    const created = (stored.posts || []).find((p: { title?: string }) => p.title === 'IST Schedule Normalized Post');
    expect(created).toBeDefined();
    expect(created.scheduledAt).toBe('2026-12-10T06:00:00.000Z');
  });

  it('imports a Studio plugin social-pack.json + media folder as pending proposals via Import Plugin Pack modal', async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'futurevision' } });
    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Import Plugin Pack/i }));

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
    expect(screen.getByRole('heading', { name: /Pack Imported Cohort Post/i })).toBeInTheDocument();
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
      const imported = (stored.posts || []).find((p: { title?: string }) => p.title === 'Pack Imported Cohort Post');
      expect(imported).toBeDefined();
      expect(imported.status).toBe('pending');
      expect(imported.scheduledAt).toBe('2026-12-11T13:30:00.000Z');
      expect(imported.mediaUrls.length).toBe(1);
    });
  });

  it('edits an existing Calendar & Queue post in Propose Post with all fields hydrated and auto-fills Reel manual audio cue', async () => {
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
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'shaurya-creation' } });
    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));

    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));

    expect(screen.getByRole('heading', { name: /Edit Post — Shaurya Creation/i })).toBeInTheDocument();
    expect((screen.getByPlaceholderText(/Bridal Katan Silk Drop/i) as HTMLInputElement).value).toBe(
      'Original Shaurya Kurti Drop',
    );
    const dtInput = screen.getByLabelText(/Proposed Date & Time/i) as HTMLInputElement;
    expect(dtInput.value).toBe('2026-12-10T19:00');
    expect(screen.getByText(/1 existing media asset\(s\) attached/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Bridal Katan Silk Drop/i), {
      target: { value: 'Updated Shaurya Kurti Drop' },
    });
    fireEvent.change(screen.getByLabelText(/Instagram Caption/i), {
      target: { value: 'Updated festive caption — WhatsApp to Order #ShauryaCreation' },
    });
    fireEvent.change(dtInput, { target: { value: '2026-12-12T13:00' } });

    fireEvent.click(screen.getByRole('button', { name: /Save Changes & Return to Queue/i }));

    expect(await screen.findByRole('heading', { name: /Updated Shaurya Kurti Drop/i })).toBeInTheDocument();
    const storedAfterEdit = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
    const updated = (storedAfterEdit.posts || []).find((p: { id?: string }) => p.id === 'post-edit-flow');
    expect(updated.title).toBe('Updated Shaurya Kurti Drop');
    expect(updated.instagramCaption).toContain('Updated festive caption');
    expect(updated.scheduledAt).toBe('2026-12-12T07:30:00.000Z');
    expect(updated.mediaUrls).toEqual(['https://cdn.test/kurti-slide-1.png']);

    // Verify selecting Reel format on Shaurya auto-fills a valid manual audio cue without blocking
    fireEvent.click(screen.getByRole('button', { name: /Propose Post/i }));
    fireEvent.change(screen.getByLabelText(/^Format$/i), { target: { value: 'reel' } });
    const audioInput = screen.getByPlaceholderText(/Music \/ Audio cue for Poster/i) as HTMLInputElement;
    expect(audioInput.value).toContain('Trending Instagram Reels audio');
    expect(screen.queryByText(/Manual Reel for Poster requires a music\/audio cue/i)).not.toBeInTheDocument();
  });

  it('routes an existing pending Reel without manualMusicCue to Poster Manual Queue with default audio cue', async () => {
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
    fireEvent.change(screen.getByLabelText(/Active brand/i), { target: { value: 'shaurya-creation' } });
    fireEvent.click(screen.getByRole('button', { name: /Calendar & Queue/i }));

    fireEvent.click(screen.getByRole('button', { name: /Send to Poster Queue/i }));

    expect(await screen.findByText(/Music cue: Trending Instagram Reels audio/i)).toBeInTheDocument();
    expect(screen.queryByText(/Manual Reel for Poster requires a music\/audio cue/i)).not.toBeInTheDocument();

    // Open Poster Manual Queue to verify inline video preview, test audio track previewer, and inline cue edit
    fireEvent.click(screen.getByRole('button', { name: /Open in Poster Queue/i }));
    expect(screen.getByText(/Preview Reel with Test Music Track/i)).toBeInTheDocument();
    const cueInput = screen.getByLabelText(/Music \/ Audio cue for Shaurya Reel Missing Cue/i);
    fireEvent.change(cueInput, { target: { value: 'Kesariya Lo-Fi — Instagram Reels Audio' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Audio Cue/i }));

    const storedAfterCue = JSON.parse(window.localStorage.getItem('brand-studio:local-state:v5') || '{}');
    const queuedReel = (storedAfterCue.posts || []).find((p: { id?: string }) => p.id === 'reel-no-cue');
    expect(queuedReel.manualMusicCue).toBe('Kesariya Lo-Fi — Instagram Reels Audio');
  });

  it('provides interactive option explainers, tabbed rulebook builder, and interactive role explorer', () => {
    render(<App />);

    // 1. AddBrandModal 3-step interactive onboarding wizard
    fireEvent.click(screen.getByRole('button', { name: /Add Brand/i }));
    fireEvent.click(screen.getByRole('button', { name: /2\. Content Style & Design/i }));
    expect(screen.getByText(/Industry Content Playbook/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /EdTech & Career/i }));
    expect(screen.getByText(/Selected "EdTech & Career":/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close modal/i }));

    // 2. BrandSettingsPage 5-tab layout + InteractiveRuleBuilder (no raw [HARD]/[SOFT] syntax)
    fireEvent.click(screen.getByRole('button', { name: /Creative & Rulebook/i }));
    fireEvent.click(screen.getByRole('button', { name: /2\. Format Rules/i }));
    expect(screen.getByText(/Resulting Reel Workflow for This Brand/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Auto-Mux Royalty-Free Track/i }));
    expect(screen.getByText(/Auto-Scheduled & Posted/i)).toBeInTheDocument();

    // 3. TeamPage Interactive Role Guide
    fireEvent.click(screen.getByRole('button', { name: /Team & Roles/i }));
    expect(screen.getByText(/Interactive Role Guide/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Poster \(Manual Execution\)/i }));
    expect(screen.getByText(/Cannot propose new drafts or edit brand rulebooks/i)).toBeInTheDocument();
  });
});
