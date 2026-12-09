import '@testing-library/jest-dom/vitest';
import { SEED_USERS } from '@brand-studio/shared';
import { fireEvent, render, screen } from '@testing-library/react';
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
});
