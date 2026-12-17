import { useEffect, useState } from 'react';
import { isFirebaseConfigured } from '../firebase';
import { cloudPcBridgeStatus } from '../services/cloudStore';
import { pcWriterStatus } from '../services/pcJobs';
import {
  ARTICLE_SYNDICATION_META,
  articleSitesFor,
  cleanApprovedFactLines,
  type ArticleSyndicationTarget,
  type WebsiteCmsType,
} from '@brand-studio/shared';
import {
  BookOpenCheck,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Gauge,
  ExternalLink,
  FolderUp,
  Globe,
  KeyRound,
  Link2,
  Mail,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShoppingBag,
  Sparkles,
  Table2,
  Terminal,
  TrendingUp,
  Unlink,
  Users,
} from 'lucide-react';
import AutoGenerateModal from '../components/AutoGenerateModal';
import WhatsAppSettingsPanel from '../components/WhatsAppSettingsPanel';
import ServerUsagePanel from '../components/ServerUsagePanel';
import ActivityLogPanel from '../components/ActivityLogPanel';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { InfoTip } from '../components/ui/InfoTip';
import { Field } from '../components/ui/StudioControls';
import { useStudio, type SettingsSection } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

/** API article sites set up on this page, with the label each shows in the site list. */
const SETTINGS_SITE_LABELS: Partial<Record<ArticleSyndicationTarget, string>> = {
  hashnode: 'Hashnode (GraphQL API — Canonical URL & Update)',
  devto: 'Dev.to (REST API — Canonical URL & Update)',
  wordpress: 'WordPress.com / Self-hosted WP REST (Opening + Media Upload)',
  blogger: 'Blogger (Google Blogger API v3 — Opening & Update)',
  tumblr: 'Tumblr (v2 API — Source URL & Update)',
  gist: 'GitHub Gist (Public Markdown PR Backlink API)',
};

/** Fix 26: the sites this brand is offered here (no Telegraph or Medium; Dev.to, Hashnode and Gist for tech brands only). */
function settingsSitesFor(brand: { id: string; techBrand?: boolean }): ArticleSyndicationTarget[] {
  return articleSitesFor(brand).filter((t) => t in SETTINGS_SITE_LABELS);
}
import BrandSettingsPage from './BrandSettingsPage';
import SocialAccountsPage from './SocialAccountsPage';
import TeamPage from './TeamPage';

export default function SettingsPage() {
  const {
    visibleBrands,
    activeBrand,
    can,
    settingsSection,
    setSettingsSection,
    showHelpIcons,
    showToast,
    saveCmsConfig,
    saveSyndicationConfig,
    startSyndicationOAuth,
    saveShopifyWebhook,
    saveReportEmailConfig,
    testMailConfig,
    saveGoogleWorkspaceConfig,
    provisionGoogleSheet,
    disconnectGoogleWorkspace,
    syncBrandToGoogleSheets,
    backupBrandMediaToGoogleDrive,
    cliBridgeOnline,
    cliBridgeUrl,
    cliBridgeProvider,
    cliBridgeAvailableProviders,
    cliBridgePreferredProvider,
    setCliBridgeUrl,
    setCliBridgePreferredProvider,
    checkCliBridge,
    connectPcWriter,
    pcStatus: studioPcStatus,
    savePcQueueConfig,
    firebaseReady,
    resetLocalDemo,
    updateBrand,
    savePaidAnalyticsConfig,
  } = useStudio();

  // The PC's own signal (every 5 min while the helper runs), re-read every minute while Settings is open.
  const [pcSignal, setPcSignal] = useState<{
    online: boolean;
    seenAt: string | null;
    canvaConnected: boolean;
    autoQueuePaused?: boolean;
    pausedBrands?: string[];
  } | null>(null);
  const brand = activeBrand ?? visibleBrands[0];
  const pcStatusBrandId = brand?.id;
  useEffect(() => {
    if (!isFirebaseConfigured || !pcStatusBrandId) return;
    let stopped = false;
    const read = () =>
      cloudPcBridgeStatus(pcStatusBrandId)
        .then((s) => {
          if (!stopped) setPcSignal(s);
        })
        .catch(() => undefined);
    void read();
    const t = window.setInterval(read, 5 * 60_000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [pcStatusBrandId]);
  const pcStatus = pcSignal ? pcWriterStatus(pcSignal) : null;
  const hasShopify = Boolean(brand?.websiteCms.type === 'shopify_blog' || brand?.shopifyIntegration?.connected);
  const canManageConns = Boolean(brand && can('manage_connections', brand.id));
  const canEditBrand = Boolean(brand && can('edit_brand_settings', brand.id));
  const canManageUsers = can('manage_users');

  // Website CMS form state
  const [cmsType, setCmsType] = useState<WebsiteCmsType>('none');
  const [cmsEndpoint, setCmsEndpoint] = useState('');
  const [cmsRepo, setCmsRepo] = useState('');
  const [cmsBranch, setCmsBranch] = useState('main');
  const [cmsPostsDir, setCmsPostsDir] = useState('_posts');
  const [cmsSiteUrl, setCmsSiteUrl] = useState('');
  const [cmsShopDomain, setCmsShopDomain] = useState('');
  const [cmsBlogId, setCmsBlogId] = useState('');
  const [cmsApiKey, setCmsApiKey] = useState('');
  const [cmsSaving, setCmsSaving] = useState(false);

  // Article cross-posting / syndication state
  const [synTarget, setSynTarget] = useState<ArticleSyndicationTarget>('hashnode');
  // Fix 52: which account this brand's row uses; follows the saved choice when the site changes.
  const [synAccount, setSynAccount] = useState<'shared' | 'own'>('shared');
  const [synAutoBrand, setSynAutoBrand] = useState(false);
  const [synAutoTarget, setSynAutoTarget] = useState(true);
  const [synApiKey, setSynApiKey] = useState('');
  const [synPubId, setSynPubId] = useState('');
  const [synSiteUrl, setSynSiteUrl] = useState('');
  const [synBlogId, setSynBlogId] = useState('');
  const [synUsername, setSynUsername] = useState('');
  const [synAccountLabel, setSynAccountLabel] = useState('');
  const [synClientId, setSynClientId] = useState('');
  const [synClientSecret, setSynClientSecret] = useState('');
  const [synOAuthBusy, setSynOAuthBusy] = useState(false);
  const [synIndexNowKey, setSynIndexNowKey] = useState('');
  const [synDailyAuto, setSynDailyAuto] = useState(false);
  const [synDailyTime, setSynDailyTime] = useState('10:00');
  const [synDailyTopics, setSynDailyTopics] = useState('');
  const [synGhRepo, setSynGhRepo] = useState('');
  const [synGhToken, setSynGhToken] = useState('');
  const [approvedFactsInput, setApprovedFactsInput] = useState('');
  const [synSaving, setSynSaving] = useState(false);

  // Shopify webhook state
  const [shopDomain, setShopDomain] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Report email & domain SMTP config state
  const [recipientsInput, setRecipientsInput] = useState('');
  const [emailMode, setEmailMode] = useState<'none' | 'godaddy_smtp' | 'resend' | 'webhook'>('none');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [fromName, setFromName] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [smtpHost, setSmtpHost] = useState('smtpout.secureserver.net');
  const [smtpPort, setSmtpPort] = useState('465');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [signatureHtml, setSignatureHtml] = useState('');
  const [applyToAllBrands, setApplyToAllBrands] = useState(false);
  const [weeklyDigestOn, setWeeklyDigestOn] = useState(true);
  const [dailyDigestOn, setDailyDigestOn] = useState(false);
  const [monthlyReportOn, setMonthlyReportOn] = useState(true);
  // Fix 31: one daily total across reports, alerts and newsletters (the mailbox blocks above its limit).
  const [dailyMailCap, setDailyMailCap] = useState('200');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailTesting, setEmailTesting] = useState(false);

  // Paid Ads, GA4 & Tag Manager config state
  const [paMetaActId, setPaMetaActId] = useState('');
  const [paMetaTok, setPaMetaTok] = useState('');
  const [paGa4Id, setPaGa4Id] = useState('');
  const [paGtmId, setPaGtmId] = useState('');
  const [paGtmPath, setPaGtmPath] = useState('');
  const [paGadsCustId, setPaGadsCustId] = useState('');
  const [paGadsDevTok, setPaGadsDevTok] = useState('');
  const [paCurrency, setPaCurrency] = useState('INR');
  const [paTargetCpa, setPaTargetCpa] = useState('');
  const [paWasteMin, setPaWasteMin] = useState('500');
  const [paClearMetaTok, setPaClearMetaTok] = useState(false);
  const [paClearGadsTok, setPaClearGadsTok] = useState(false);
  const [paSaving, setPaSaving] = useState(false);

  // System CLI bridge state
  const [bridgeDraftUrl, setBridgeDraftUrl] = useState(cliBridgeUrl);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [pcWriterBusy, setPcWriterBusy] = useState(false);
  const [pcWriterToken, setPcWriterToken] = useState('');
  const [queueCfgBusy, setQueueCfgBusy] = useState(false);
  const [settingsErr, setSettingsErr] = useState('');

  // Google Drive & Sheets automation state
  const [sheetInput, setSheetInput] = useState('');
  const [driveInput, setDriveInput] = useState('');
  const [gwRefreshToken, setGwRefreshToken] = useState('');
  const [gwClientId, setGwClientId] = useState('');
  const [gwClientSecret, setGwClientSecret] = useState('');
  const [gwGeminiKey, setGwGeminiKey] = useState('');
  const [gwAutoDrive, setGwAutoDrive] = useState(true);
  const [gwAutoSheets, setGwAutoSheets] = useState(true);
  const [gwAutoBriefs, setGwAutoBriefs] = useState(true);
  const [gwBusy, setGwBusy] = useState<'save' | 'sheets' | 'drive' | null>(null);
  const [showAutoGen, setShowAutoGen] = useState(false);

  useEffect(() => {
    if (!brand) return;
    setCmsType(brand.websiteCms.type);
    setCmsEndpoint(brand.websiteCms.endpointUrl ?? '');
    const labelRepoBranch = (brand.websiteCms.detailLabel || '').split('@');
    setCmsRepo(
      labelRepoBranch[0]?.includes('/')
        ? labelRepoBranch[0]
        : brand.id === 'futurevision'
          ? 'futurevisioncomputersinstitute-oss/homefuturevision'
          : '',
    );
    setCmsBranch(labelRepoBranch[1] || 'main');
    setCmsPostsDir(brand.id === 'futurevision' ? 'blog-src/posts' : '_posts');
    setCmsSiteUrl(brand.website ?? '');
    setCmsShopDomain(
      brand.shopifyIntegration?.shopDomain ??
        brand.website?.replace(/^https?:\/\//i, '').replace(/\/+$/, '') ??
        '',
    );
    setCmsApiKey('');
    setSynAutoBrand(Boolean(brand.autoCrossPostOnPublish));
    const offeredSites = settingsSitesFor(brand);
    const nextSite = offeredSites.includes(synTarget) ? synTarget : offeredSites[0] ?? 'wordpress';
    setSynTarget(nextSite);
    setSynAccount(brand.syndicationTargets?.[nextSite]?.account ?? 'shared');
    setSynIndexNowKey(brand.indexNowKey ?? '');
    setSynDailyAuto(Boolean(brand.autoGenerateDailyArticle));
    setSynDailyTime(brand.dailyArticleTimeIst || '10:00');
    setSynDailyTopics((brand.dailyArticleTopics ?? []).join(', '));
    setSynGhRepo(brand.githubActionsRepo ?? '');
    setSynGhToken('');
    setApprovedFactsInput((brand.approvedFacts ?? []).join('\n'));
    setSynApiKey('');
    setSynPubId('');
    setSynSiteUrl('');
    setSynBlogId('');
    setSynUsername('');
    setSynAccountLabel('');
    setRecipientsInput(brand.reportRecipients?.join(', ') ?? '');
    setEmailMode(brand.mailConfig?.provider ?? 'none');
    setFromEmail(brand.mailConfig?.fromEmail ?? '');
    setFromName(brand.mailConfig?.fromName ?? brand.name);
    setReplyTo(brand.mailConfig?.replyTo ?? '');
    setSmtpHost(brand.mailConfig?.smtpHost ?? 'smtpout.secureserver.net');
    setSmtpPort(String(brand.mailConfig?.smtpPort ?? 465));
    setSmtpUser(brand.mailConfig?.smtpUser ?? '');
    setSmtpPass('');
    setSignatureHtml(brand.mailConfig?.signatureHtml ?? '');
    setApplyToAllBrands(false);
    setWeeklyDigestOn(brand.mailConfig?.weeklyReportEnabled ?? true);
    setDailyDigestOn(brand.mailConfig?.dailyDigestEnabled ?? false);
    setMonthlyReportOn(brand.mailConfig?.monthlyReportEnabled ?? true);
    setDailyMailCap(String(brand.mailConfig?.dailyCap ?? 200));
    setPaMetaActId(brand.paidAnalytics?.metaAdAccountId ?? '');
    setPaMetaTok('');
    setPaGa4Id(brand.paidAnalytics?.ga4PropertyId ?? '');
    setPaGtmId(brand.paidAnalytics?.gtmContainerId ?? '');
    setPaGtmPath(brand.paidAnalytics?.gtmContainerPath ?? '');
    setPaGadsCustId(brand.paidAnalytics?.googleAdsCustomerId ?? '');
    setPaGadsDevTok('');
    setPaCurrency(brand.paidAnalytics?.currency ?? 'INR');
    setPaTargetCpa(brand.paidAnalytics?.targetCpa ? String(brand.paidAnalytics.targetCpa) : '');
    setPaWasteMin(String(brand.paidAnalytics?.wasteMinSpend ?? 500));
    setPaClearMetaTok(false);
    setPaClearGadsTok(false);
    setSheetInput(brand.googleWorkspace?.spreadsheetUrl || brand.googleWorkspace?.spreadsheetId || '');
    setDriveInput(brand.googleWorkspace?.driveFolderUrl || brand.googleWorkspace?.driveFolderId || '');
    setGwRefreshToken('');
    setGwClientId('');
    setGwClientSecret('');
    setGwGeminiKey('');
    setGwAutoDrive(brand.googleWorkspace?.autoBackupMediaToDrive ?? true);
    setGwAutoSheets(brand.googleWorkspace?.autoSyncToSheets ?? true);
    setGwAutoBriefs(brand.googleWorkspace?.autoGenerateFromBriefs ?? true);
    setSettingsErr('');
  }, [brand?.id]);

  const [openAdvancedCard, setOpenAdvancedCard] = useState<'google' | 'analytics' | 'shopify' | 'system' | 'usage' | 'activity' | null>(null);

  type TopSettingsTab = 'accounts' | 'rules' | 'emails' | 'advanced';
  const topTabFromSection = (sec: SettingsSection): TopSettingsTab => {
    if (sec === 'accounts' || sec === 'website' || sec === 'whatsapp') return 'accounts';
    if (sec === 'rules') return 'rules';
    if (sec === 'emails') return 'emails';
    return 'advanced';
  };

  const activeTopTab = topTabFromSection(settingsSection);

  const visibleTopTabs: {
    id: TopSettingsTab;
    targetSection: SettingsSection;
    label: string;
    hint: string;
    icon: typeof BookOpenCheck;
    visible: boolean;
  }[] = [
    {
      id: 'accounts',
      targetSection: 'accounts',
      label: '1. Accounts & Keys',
      hint: 'Social, Blog & WhatsApp logins',
      icon: Link2,
      visible: canManageConns || Boolean(brand && can('wa_manage', brand.id)),
    },
    {
      id: 'rules',
      targetSection: 'rules',
      label: '2. Brand Look & Schedule',
      hint: 'Colors, days, times & safety',
      icon: BookOpenCheck,
      visible: canEditBrand,
    },
    {
      id: 'emails',
      targetSection: 'emails',
      label: '3. Reports & Alerts',
      hint: 'Client emails & domain SMTP',
      icon: Mail,
      visible: canManageConns,
    },
    {
      id: 'advanced',
      targetSection: canManageUsers ? 'team' : 'google',
      label: '4. Team & Integrations',
      hint: 'Team roles, Sheets, Ads & PC tools',
      icon: Users,
      visible: canManageUsers || canManageConns,
    },
  ];

  const allowedTopTabs = visibleTopTabs.filter((t) => t.visible);
  const resolvedTopTab = allowedTopTabs.some((t) => t.id === activeTopTab)
    ? activeTopTab
    : allowedTopTabs[0]?.id ?? 'accounts';

  const currentSection: SettingsSection =
    settingsSection === 'google' || settingsSection === 'analytics' || settingsSection === 'shopify' || settingsSection === 'system' || settingsSection === 'usage' || settingsSection === 'activity'
      ? settingsSection
      : resolvedTopTab === 'accounts'
        ? settingsSection === 'website' || settingsSection === 'whatsapp'
          ? settingsSection
          : 'accounts'
        : resolvedTopTab === 'rules'
          ? 'rules'
          : resolvedTopTab === 'emails'
            ? 'emails'
            : canManageUsers
              ? 'team'
              : 'advanced';

  const activeIntegrationCard =
    settingsSection === 'google' || settingsSection === 'analytics' || settingsSection === 'shopify' || settingsSection === 'system' || settingsSection === 'usage' || settingsSection === 'activity'
      ? settingsSection
      : openAdvancedCard;

  async function handleSaveCms(e: React.FormEvent) {
    e.preventDefault();
    if (!brand) return;
    setCmsSaving(true);
    setSettingsErr('');
    try {
      await saveCmsConfig(brand.id, {
        type: cmsType,
        endpointUrl: cmsEndpoint,
        apiKey: cmsApiKey,
        repo: cmsRepo,
        branch: cmsBranch,
        postsDir: cmsPostsDir,
        siteUrl: cmsSiteUrl,
        shopDomain: cmsShopDomain,
        blogId: cmsBlogId,
      });
      setCmsApiKey('');
      showToast({ message: `Saved ${cmsType} website connector for ${brand.name}.` });
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Failed to save website connector.');
    } finally {
      setCmsSaving(false);
    }
  }

  async function handleSaveSyndication(e: React.FormEvent) {
    e.preventDefault();
    if (!brand) return;
    setSynSaving(true);
    setSettingsErr('');
    try {
      await saveSyndicationConfig(brand.id, {
        target: synTarget,
        enabled: true,
        account: synAccount,
        autoPostOnPublish: synAutoTarget,
        autoCrossPostOnPublish: synAutoBrand,
        ...(synApiKey.trim() ? { apiKey: synApiKey.trim() } : {}),
        ...(synClientId.trim() ? { clientId: synClientId.trim() } : {}),
        ...(synClientSecret.trim() ? { clientSecret: synClientSecret.trim() } : {}),
        ...(synPubId.trim() ? { publicationId: synPubId.trim() } : {}),
        ...(synSiteUrl.trim() ? { siteUrl: synSiteUrl.trim() } : {}),
        ...(synBlogId.trim() ? { blogId: synBlogId.trim() } : {}),
        ...(synUsername.trim() ? { username: synUsername.trim() } : {}),
        ...(synAccountLabel.trim() ? { accountLabel: synAccountLabel.trim() } : {}),
        indexNowKey: synIndexNowKey.trim(),
        autoGenerateDailyArticle: synDailyAuto,
        dailyArticleTimeIst: synDailyTime.trim() || '10:00',
        dailyArticleTopics: synDailyTopics
          .split(/[,\n]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        githubActionsRepo: synGhRepo.trim(),
        ...(synGhToken.trim() ? { ghToken: synGhToken.trim() } : {}),
      });
      await updateBrand(brand.id, { approvedFacts: cleanApprovedFactLines(approvedFactsInput) });
      setSynApiKey('');
      setSynClientId('');
      setSynClientSecret('');
      setSynGhToken('');
      showToast({ message: `Saved ${ARTICLE_SYNDICATION_META[synTarget].label} cross-posting & daily schedule settings for ${brand.name}.` });
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Failed to save cross-posting settings.');
    } finally {
      setSynSaving(false);
    }
  }

  const originBase = typeof window !== 'undefined' ? window.location.origin : 'https://fv-brand-studio.web.app';
  const liveWebhookUrl = brand
    ? `${originBase.includes('localhost') ? 'https://fv-brand-studio.web.app' : originBase}/api/shopifyWebhook?brandId=${brand.id}`
    : '';

  async function handleSaveWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (!brand || webhookSecret.trim().length < 8) return;
    setWebhookBusy(true);
    setSettingsErr('');
    try {
      await saveShopifyWebhook(brand.id, shopDomain, webhookSecret.trim());
      setWebhookSecret('');
      showToast({ message: `Shopify webhook secret saved for ${brand.name}.` });
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Failed to save webhook secret.');
    } finally {
      setWebhookBusy(false);
    }
  }

  async function handleSaveEmails(e: React.FormEvent) {
    e.preventDefault();
    if (!brand) return;
    setEmailSaving(true);
    setSettingsErr('');
    try {
      const recipients = recipientsInput
        .split(/[\s,;]+/)
        .map((r) => r.trim())
        .filter(Boolean);
      await saveReportEmailConfig(brand.id, {
        recipients,
        ...(emailMode !== 'none'
          ? {
              mode: emailMode,
              endpointUrl,
              apiKey,
              fromEmail,
              fromName,
              replyTo,
              smtpHost,
              smtpPort: Number(smtpPort) || 465,
              smtpUser,
              smtpPass,
              ...(signatureHtml.trim() ? { signatureHtml: signatureHtml.trim() } : { signatureHtml: '' }),
              applyToAllBrands,
              weeklyReportEnabled: weeklyDigestOn,
              dailyDigestEnabled: dailyDigestOn,
              monthlyReportEnabled: monthlyReportOn,
              ...(Number(dailyMailCap) >= 1 ? { dailyCap: Math.min(5000, Math.floor(Number(dailyMailCap))) } : {}),
            }
          : { signatureHtml: signatureHtml.trim() }),
      });
      setApiKey('');
      setSmtpPass('');
      showToast({
        message: applyToAllBrands
          ? `Saved ${recipients.length} recipient(s) & applied domain mail settings across all active brands.`
          : `Saved ${recipients.length} client report email(s) & domain mail settings.`,
      });
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Failed to save email settings.');
    } finally {
      setEmailSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          {brand && <BrandAvatar brand={brand} size="lg" />}
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Accounts &amp; Settings{brand ? ` — ${brand.name}` : ''}
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Connect social &amp; blog accounts, pick your posting schedule, and manage reports cleanly.
            </p>
          </div>
        </div>
      </div>

      {/* 4 Calm Top Settings Tabs */}
      <div role="tablist" aria-label="Settings sections" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {allowedTopTabs.map((sec) => {
          const Icon = sec.icon;
          const active = resolvedTopTab === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setOpenAdvancedCard(null);
                setSettingsSection(sec.targetSection);
              }}
              className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  active ? 'bg-teal-500 text-slate-950' : 'bg-stone-100 text-slate-600'
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-extrabold">{sec.label}</span>
                <span className={`block text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>{sec.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      {settingsErr && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-sm font-semibold text-rose-800">
          {settingsErr}
        </div>
      )}

      {/* TAB 1: ACCOUNTS & KEYS (Social, Website Blog, WhatsApp) */}
      {resolvedTopTab === 'accounts' && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              {
                id: 'accounts' as const,
                label: 'Social Accounts',
                desc: 'Instagram, Facebook, LinkedIn, YouTube, Pinterest',
                icon: Link2,
                visible: canManageConns,
              },
              {
                id: 'website' as const,
                label: 'Website for articles',
                desc: brand?.websiteCms.configured ? `Connected (${brand.websiteCms.type})` : 'Connect your store or blog',
                icon: Globe,
                visible: canManageConns,
              },
              {
                id: 'whatsapp' as const,
                label: 'WhatsApp',
                desc: 'QR Scanner reports or Cloud API',
                icon: MessageCircle,
                visible: Boolean(brand && can('wa_manage', brand.id)),
              },
            ]
              .filter((sub) => sub.visible)
              .map((sub) => {
                const SubIcon = sub.icon;
                const active = currentSection === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSettingsSection(sub.id)}
                    className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${
                      active
                        ? 'border-teal-700 bg-teal-50/70 text-teal-950 ring-2 ring-teal-700/15'
                        : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        active ? 'bg-teal-700 text-white' : 'bg-stone-100 text-slate-600'
                      }`}
                    >
                      <SubIcon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-extrabold">{sub.label}</span>
                      <span className="block truncate text-xs text-slate-500">{sub.desc}</span>
                    </span>
                  </button>
                );
              })}
          </div>

          {currentSection === 'accounts' && <SocialAccountsPage />}
          {currentSection === 'whatsapp' && brand && <WhatsAppSettingsPanel brand={brand} />}
        </div>
      )}

      {/* TAB 2: BRAND LOOK & SCHEDULE */}
      {resolvedTopTab === 'rules' && <BrandSettingsPage />}

      {/* TAB 4 HEADER & TEAM + INTEGRATION SELECTOR */}
      {resolvedTopTab === 'advanced' && (
        <div className="space-y-6">
          {canManageUsers && <TeamPage />}

          <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-lg font-extrabold text-slate-900">Optional Integrations &amp; Tech Tools</h2>
                  <InfoTip helpId="settings.advancedTools" label="Team & Integrations" visible={showHelpIcons} />
                </div>
                <p className="text-xs text-slate-500">
                  Only open these when setting up spreadsheets, ad tracking pixels, Shopify sync, or the local PC writer.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  id: 'google' as const,
                  label: 'Google Sheets & Drive',
                  desc: brand?.googleWorkspace?.connected ? 'Connected ✓' : 'Sync reports & media',
                  icon: Table2,
                  visible: canManageConns,
                },
                {
                  id: 'analytics' as const,
                  label: 'Ads & Tracking',
                  desc: 'Meta Ads, GA4 & GTM',
                  icon: TrendingUp,
                  visible: canManageConns,
                },
                {
                  id: 'shopify' as const,
                  label: 'Shopify Sync',
                  desc: brand?.shopifyIntegration?.connected ? 'Connected ✓' : 'Auto product drafts',
                  icon: ShoppingBag,
                  visible: canManageConns && hasShopify,
                },
                {
                  id: 'usage' as const,
                  label: 'Server usage',
                  desc: 'Free limits & alerts',
                  icon: Gauge,
                  visible: canManageUsers,
                },
                {
                  id: 'activity' as const,
                  label: 'Activity log',
                  desc: 'Who did what, and when',
                  icon: ScrollText,
                  visible: canManageUsers,
                },
                {
                  id: 'system' as const,
                  label: 'System & PC Bridge',
                  desc: cliBridgeOnline ? 'Bridge Online ✓' : 'CLI Bridge & storage',
                  icon: Terminal,
                  visible: canManageUsers,
                },
              ]
                .filter((card) => card.visible)
                .map((card) => {
                  const CardIcon = card.icon;
                  const open = activeIntegrationCard === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      role="tab"
                      aria-selected={open}
                      onClick={() => {
                        if (open && settingsSection === card.id) {
                          setOpenAdvancedCard(null);
                          setSettingsSection(canManageUsers ? 'team' : 'advanced');
                        } else {
                          setOpenAdvancedCard(card.id);
                          setSettingsSection(card.id);
                        }
                      }}
                      className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${
                        open
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-stone-200 bg-stone-50/70 text-slate-800 hover:bg-stone-100'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          open ? 'bg-teal-500 text-slate-950' : 'bg-white text-slate-600 border border-stone-200'
                        }`}
                      >
                        <CardIcon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-extrabold">{card.label}</span>
                        <span className={`block truncate text-[11px] ${open ? 'text-slate-300' : 'text-slate-500'}`}>
                          {card.desc}
                        </span>
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Website for articles */}
      {currentSection === 'website' && brand && (
        <div className="max-w-2xl space-y-6">
          <form onSubmit={handleSaveCms} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <h2 className="text-lg font-extrabold text-slate-900">Website for articles — {brand.name}</h2>
              <InfoTip helpId="settings.cms" label="Website for articles" visible={showHelpIcons} />
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                brand.websiteCms.configured ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-slate-600'
              }`}
            >
              {brand.websiteCms.configured ? `Connected (${brand.websiteCms.type})` : brand.websiteCms.type}
            </span>
          </div>

          <Field label="Connector type" helpId="settings.cms" showHelpIcons={showHelpIcons}>
            <select
              value={cmsType}
              onChange={(e) => setCmsType(e.target.value as WebsiteCmsType)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
            >
              <option value="github_pages">GitHub Pages (Future Vision)</option>
              <option value="shopify_blog">Shopify Admin Blog (Akruti)</option>
              <option value="nerdit_firestore">NERDIT Drafts-Only Import Key</option>
              <option value="custom_webhook">Custom HTTPS Webhook</option>
              <option value="none">None (Hold in Studio)</option>
            </select>
          </Field>

          {cmsType === 'github_pages' && (
            <div className="space-y-4">
              <Field label="GitHub repo (owner/repo)" helpId="settings.cmsRepo" showHelpIcons={showHelpIcons}>
                <input
                  placeholder={HELP_TEXT['settings.cmsRepo'].placeholder}
                  value={cmsRepo}
                  onChange={(e) => setCmsRepo(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Branch" helpId="settings.cmsBranch" showHelpIcons={showHelpIcons}>
                  <input
                    placeholder={HELP_TEXT['settings.cmsBranch'].placeholder}
                    value={cmsBranch}
                    onChange={(e) => setCmsBranch(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                </Field>
                <Field label="Posts folder" helpId="settings.cmsPostsDir" showHelpIcons={showHelpIcons}>
                  <input
                    placeholder={HELP_TEXT['settings.cmsPostsDir'].placeholder}
                    value={cmsPostsDir}
                    onChange={(e) => setCmsPostsDir(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                </Field>
              </div>
              <Field label="GitHub access token (Contents write)" helpId="settings.cmsToken" showHelpIcons={showHelpIcons}>
                <input
                  type="password"
                  placeholder="Paste GitHub token (github_pat_...) with Contents write"
                  value={cmsApiKey}
                  onChange={(e) => setCmsApiKey(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
            </div>
          )}

          {cmsType === 'shopify_blog' && (
            <div className="space-y-4">
              <Field label="Shopify domain" helpId="settings.cmsShopDomain" showHelpIcons={showHelpIcons}>
                <input
                  placeholder={HELP_TEXT['settings.cmsShopDomain'].placeholder}
                  value={cmsShopDomain}
                  onChange={(e) => setCmsShopDomain(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <Field label="Blog ID or handle (optional)" helpId="settings.cmsBlogId" showHelpIcons={showHelpIcons}>
                <input
                  placeholder={HELP_TEXT['settings.cmsBlogId'].placeholder}
                  value={cmsBlogId}
                  onChange={(e) => setCmsBlogId(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <Field label="Shopify Admin API token" helpId="settings.cmsToken" showHelpIcons={showHelpIcons}>
                <input
                  type="password"
                  placeholder="Paste Shopify Admin API token (shpat_...)"
                  value={cmsApiKey}
                  onChange={(e) => setCmsApiKey(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
            </div>
          )}

          {cmsType === 'nerdit_firestore' && (
            <div className="space-y-4">
              <Field label="NERDIT articleAction URL" helpId="settings.cmsEndpoint" showHelpIcons={showHelpIcons}>
                <input
                  type="url"
                  placeholder={HELP_TEXT['settings.cmsEndpoint'].placeholder}
                  value={cmsEndpoint}
                  onChange={(e) => setCmsEndpoint(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <Field label="NERDIT writer key" helpId="settings.cmsToken" showHelpIcons={showHelpIcons}>
                <input
                  type="password"
                  placeholder={HELP_TEXT['settings.cmsToken'].placeholder}
                  value={cmsApiKey}
                  onChange={(e) => setCmsApiKey(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
            </div>
          )}

          {cmsType === 'custom_webhook' && (
            <div className="space-y-4">
              <Field label="Webhook HTTPS URL" helpId="settings.cmsEndpoint" showHelpIcons={showHelpIcons}>
                <input
                  type="url"
                  placeholder={HELP_TEXT['settings.cmsEndpoint'].placeholder}
                  value={cmsEndpoint}
                  onChange={(e) => setCmsEndpoint(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <Field label="Bearer secret (optional)" helpId="settings.cmsToken" showHelpIcons={showHelpIcons}>
                <input
                  type="password"
                  placeholder={HELP_TEXT['settings.cmsToken'].placeholder}
                  value={cmsApiKey}
                  onChange={(e) => setCmsApiKey(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
            </div>
          )}

          <button
            type="submit"
            disabled={cmsSaving}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {cmsSaving ? 'Saving…' : 'Save website connector'}
          </button>
          </form>

          {/* Auto Cross-Posting & Syndication Sites (Hashnode, Dev.to, WordPress, Blogger, Tumblr, Medium) */}
          <form onSubmit={handleSaveSyndication} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">Auto Cross-Posting Sites — {brand.name}</h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Like NERDIT Article Auto-Post: cross-post published articles with canonical backlinks automatically.
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  brand.autoCrossPostOnPublish ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-slate-600'
                }`}
              >
                {brand.autoCrossPostOnPublish ? 'Auto-cross-post ON' : 'Manual cross-post'}
              </span>
            </div>

            {settingsSitesFor(brand).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {settingsSitesFor(brand).map((key) => {
                  const cfg = brand.syndicationTargets?.[key];
                  return (
                    <span
                      key={key}
                      className={`rounded-full border px-3 py-1 text-xs font-bold ${
                        cfg?.configured
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-stone-200 bg-stone-50 text-slate-500'
                      }`}
                    >
                      {ARTICLE_SYNDICATION_META[key]?.label || key}:{' '}
                      {cfg?.configured ? `Connected${cfg.lastFour ? ` (••••${cfg.lastFour})` : ''}` : 'Not connected'}
                      {cfg ? ` · ${cfg.account === 'own' ? 'own account' : 'shared account'}` : ''}
                    </span>
                  );
                })}
              </div>
            )}

            <label className="flex items-start gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={synAutoBrand}
                onChange={(e) => setSynAutoBrand(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-teal-700"
              />
              <span>Automatically cross-post to enabled API targets right after publishing an article to your website</span>
            </label>

            <Field label="Target site to configure" helpId="settings.syndicationTarget" showHelpIcons={showHelpIcons}>
              <select
                aria-label="Cross-post target platform"
                value={synTarget}
                onChange={(e) => {
                  const next = e.target.value as ArticleSyndicationTarget;
                  setSynTarget(next);
                  setSynAccount(brand.syndicationTargets?.[next]?.account ?? 'shared');
                }}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
              >
                {settingsSitesFor(brand).map((t) => (
                  <option key={t} value={t}>
                    {SETTINGS_SITE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Which account posts" helpId="settings.syndicationAccount" showHelpIcons={showHelpIcons}>
              <select
                aria-label="Account for this site"
                value={synAccount}
                onChange={(e) => setSynAccount(e.target.value === 'own' ? 'own' : 'shared')}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
              >
                <option value="shared">Shared account (all brands)</option>
                <option value="own">This brand's own account</option>
              </select>
            </Field>
            <p className="rounded-xl bg-stone-50 px-3.5 py-2 text-xs font-medium text-slate-700">
              {synAccount === 'own'
                ? "Posts use this brand's own account: the keys below are saved for this brand only."
                : canManageUsers
                  ? 'Posts use the shared account: the keys below are saved once for every brand.'
                  : 'Posts use the shared account. Only an admin can change its keys.'}
            </p>

            <p className="rounded-xl bg-sky-50 px-3.5 py-2 text-xs font-medium text-sky-900">
              {ARTICLE_SYNDICATION_META[synTarget].modeNote}
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Account / Publication label (optional)" helpId="settings.syndicationAccount" showHelpIcons={showHelpIcons}>
                <input
                  placeholder="e.g. nerdit.hashnode.dev or @nerdit"
                  value={synAccountLabel}
                  onChange={(e) => setSynAccountLabel(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>

              {synTarget === 'hashnode' && (
                <Field label="Hashnode Publication ID" helpId="settings.syndicationAccount" showHelpIcons={showHelpIcons}>
                  <input
                    placeholder="e.g. 64f1c..."
                    value={synPubId}
                    onChange={(e) => setSynPubId(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                </Field>
              )}

              {(synTarget === 'wordpress' || synTarget === 'tumblr') && (
                <Field label={synTarget === 'wordpress' ? 'WordPress site domain / URL' : 'Tumblr blog identifier'} helpId="settings.syndicationAccount" showHelpIcons={showHelpIcons}>
                  <input
                    placeholder={synTarget === 'wordpress' ? 'e.g. futurevisioncomputers.wordpress.com' : 'e.g. futurevisioncomputers-blog'}
                    value={synSiteUrl}
                    onChange={(e) => setSynSiteUrl(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                </Field>
              )}

              {synTarget === 'blogger' && (
                <Field label="Blogger Blog ID" helpId="settings.syndicationAccount" showHelpIcons={showHelpIcons}>
                  <input
                    placeholder="Numeric Blog ID from Blogger URL"
                    value={synBlogId}
                    onChange={(e) => setSynBlogId(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                </Field>
              )}

              {synTarget === 'wordpress' && (
                <Field label="WordPress username (self-hosted only)" helpId="settings.syndicationAccount" showHelpIcons={showHelpIcons}>
                  <input
                    placeholder="Optional for WordPress.com OAuth"
                    value={synUsername}
                    onChange={(e) => setSynUsername(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                </Field>
              )}
            </div>

            <Field
              label={
                synTarget === 'blogger'
                  ? 'Google OAuth Access Token (optional if Google Workspace is connected)'
                  : synTarget === 'medium'
                    ? 'Legacy Medium Integration Token (leave blank to use Medium Importer)'
                    : 'API Key / Access Token / Application Password'
              }
              helpId="settings.syndicationToken"
              showHelpIcons={showHelpIcons}
            >
              <input
                type="password"
                placeholder={ARTICLE_SYNDICATION_META[synTarget].credentialHint}
                value={synApiKey}
                onChange={(e) => setSynApiKey(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={synAutoTarget}
                onChange={(e) => setSynAutoTarget(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              Include {ARTICLE_SYNDICATION_META[synTarget].label} when Auto Cross-Post runs
            </label>

            {(synTarget === 'blogger' || synTarget === 'wordpress' || synTarget === 'tumblr') && (
              <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900">
                      1-Click OAuth Connect — {ARTICLE_SYNDICATION_META[synTarget].label}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Callback URL: <code className="font-mono text-slate-800">{originBase}/api/articleOAuth</code>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={synOAuthBusy}
                    onClick={async () => {
                      setSynOAuthBusy(true);
                      setSettingsErr('');
                      try {
                        const url = await startSyndicationOAuth(brand.id, synTarget, {
                          account: synAccount,
                          ...(synClientId.trim() ? { clientId: synClientId.trim() } : {}),
                          ...(synClientSecret.trim() ? { clientSecret: synClientSecret.trim() } : {}),
                        });
                        window.location.assign(url);
                      } catch (err) {
                        setSettingsErr(err instanceof Error ? err.message : 'Could not start OAuth Connect.');
                        setSynOAuthBusy(false);
                      }
                    }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {synOAuthBusy ? 'Opening OAuth…' : `Connect ${ARTICLE_SYNDICATION_META[synTarget].label} via OAuth`}
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="OAuth Client ID (leave blank if already saved)" helpId="settings.syndicationAccount" showHelpIcons={showHelpIcons}>
                    <input
                      placeholder="Paste OAuth App Client ID"
                      value={synClientId}
                      onChange={(e) => setSynClientId(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                    />
                  </Field>
                  <Field label="OAuth Client Secret (leave blank if already saved)" helpId="settings.syndicationToken" showHelpIcons={showHelpIcons}>
                    <input
                      type="password"
                      placeholder="Paste OAuth App Client Secret"
                      value={synClientSecret}
                      onChange={(e) => setSynClientSecret(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                    />
                  </Field>
                </div>
              </div>
            )}

            <Field label="IndexNow Key (optional — instant Bing/Yandex/AI indexing ping)" helpId="settings.indexNow" showHelpIcons={showHelpIcons}>
              <input
                placeholder="Optional 32-char hex key matching https://yoursite/<key>.txt"
                value={synIndexNowKey}
                onChange={(e) => setSynIndexNowKey(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>

            {/* Daily Auto-Generate Article + GitHub Actions & Local Task Scheduler Sync */}
            <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
              <p className="text-xs font-extrabold text-slate-900">
                Daily Auto-Generate Article &amp; GitHub / Local Auto-Schedule
              </p>
              <label className="flex items-start gap-2.5 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={synDailyAuto}
                  onChange={(e) => setSynDailyAuto(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-teal-700"
                />
                <span>Auto-generate 1 new SEO article every day &amp; schedule it for Manager approval (Articles → Proposed)</span>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Daily target publish time (IST)" helpId="settings.syndicationTarget" showHelpIcons={showHelpIcons}>
                  <input
                    aria-label="Daily article IST time"
                    type="time"
                    value={synDailyTime}
                    onChange={(e) => setSynDailyTime(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                  />
                </Field>
                <Field label="GitHub Actions cross-post repo" helpId="settings.cmsRepo" showHelpIcons={showHelpIcons}>
                  <input
                    aria-label="GitHub Actions cross-post repo"
                    placeholder="e.g. futurevisioncomputers/nerdit-cloud-poster"
                    value={synGhRepo}
                    onChange={(e) => setSynGhRepo(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                  />
                </Field>
              </div>

              <Field label="Rotating daily article topics (comma-separated)" helpId="articles.keyword" showHelpIcons={showHelpIcons}>
                <input
                  aria-label="Daily article topic queue"
                  placeholder="Python FastAPI, SQL Indexing, Agentic AI Workflows, RAG Pipelines"
                  value={synDailyTopics}
                  onChange={(e) => setSynDailyTopics(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
              </Field>

              <Field label="GitHub PAT token (optional — trigger cloud workflows from Brand Studio)" helpId="settings.syndicationToken" showHelpIcons={showHelpIcons}>
                <input
                  type="password"
                  placeholder="Optional github_pat_... with Actions write on nerdit-cloud-poster"
                  value={synGhToken}
                  onChange={(e) => setSynGhToken(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
              </Field>

              <Field
                label="Approved numeric facts allowlist (1 fact per line — holds unsourced article stats)"
                helpId="articles.keyword"
                showHelpIcons={showHelpIcons}
              >
                <textarea
                  rows={3}
                  aria-label="Approved numeric facts"
                  placeholder="e.g. Future Vision Computers has 3 Surat centres (Vesu, Citylight, Pal) and 20+ years experience"
                  value={approvedFactsInput}
                  onChange={(e) => setApprovedFactsInput(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
              </Field>
            </div>

            <button
              type="submit"
              disabled={synSaving}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {synSaving ? 'Saving…' : `Save ${ARTICLE_SYNDICATION_META[synTarget].label} cross-post settings`}
            </button>
          </form>
        </div>
      )}

      {/* Shopify (inside Tab 4 Optional Integrations) */}
      {resolvedTopTab === 'advanced' && activeIntegrationCard === 'shopify' && brand && (
        <form onSubmit={handleSaveWebhook} className="max-w-2xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <h2 className="text-lg font-extrabold text-slate-900">Shopify product sync — {brand.name}</h2>
              <InfoTip helpId="settings.shopifyWebhook" label="Shopify product sync" visible={showHelpIcons} />
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                brand.shopifyIntegration?.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-slate-600'
              }`}
            >
              {brand.shopifyIntegration?.connected
                ? `Active (••••${brand.shopifyIntegration.lastFour || '****'})`
                : 'Not configured'}
            </span>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-2 text-xs">
            <p className="font-bold text-slate-700">Paste this URL in Shopify Admin → Settings → Notifications → Webhooks:</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-slate-800">
                {liveWebhookUrl}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(liveWebhookUrl).catch(() => {});
                  setCopiedWebhook(true);
                  window.setTimeout(() => setCopiedWebhook(false), 1800);
                }}
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 font-bold text-slate-700"
              >
                {copiedWebhook ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4" />}
                {copiedWebhook ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <Field label="Shopify domain (optional)" helpId="settings.shopifyDomain" showHelpIcons={showHelpIcons}>
            <input
              placeholder={brand.shopifyIntegration?.shopDomain || HELP_TEXT['settings.shopifyDomain'].placeholder}
              value={shopDomain}
              onChange={(e) => setShopDomain(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field label="Shopify webhook signing secret" helpId="settings.shopifySecret" showHelpIcons={showHelpIcons}>
            <input
              required
              type="password"
              minLength={8}
              placeholder={HELP_TEXT['settings.shopifySecret'].placeholder}
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <button
            type="submit"
            disabled={webhookBusy || webhookSecret.trim().length < 8}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {webhookBusy ? 'Saving…' : 'Save Shopify secret'}
          </button>
        </form>
      )}

      {/* Google Sheets & Drive (inside Tab 4 Optional Integrations) */}
      {resolvedTopTab === 'advanced' && activeIntegrationCard === 'google' && brand && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setGwBusy('save');
            setSettingsErr('');
            try {
              await saveGoogleWorkspaceConfig(brand.id, {
                spreadsheetId: sheetInput,
                driveFolderId: driveInput,
                ...(gwRefreshToken.trim() ? { refreshToken: gwRefreshToken.trim() } : {}),
                ...(gwClientId.trim() ? { clientId: gwClientId.trim() } : {}),
                ...(gwClientSecret.trim() ? { clientSecret: gwClientSecret.trim() } : {}),
                ...(gwGeminiKey.trim() ? { geminiApiKey: gwGeminiKey.trim() } : {}),
                autoBackupMediaToDrive: gwAutoDrive,
                autoSyncToSheets: gwAutoSheets,
                autoGenerateFromBriefs: gwAutoBriefs,
              });
              setGwRefreshToken('');
              setGwGeminiKey('');
              showToast({ message: `Saved Google Drive & Sheets automation for ${brand.name}.` });
            } catch (err) {
              setSettingsErr(err instanceof Error ? err.message : 'Failed to save Google Workspace config.');
            } finally {
              setGwBusy(null);
            }
          }}
          className="max-w-2xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
                <Cloud className="h-5 w-5 text-teal-700" /> Google Drive &amp; Sheets Automation — {brand.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Sync reports, generated posts &amp; articles to Google Sheets, store images/clips/Reels in Google Drive, and auto-generate campaigns in the cloud.
              </p>
            </div>
            {brand.googleWorkspace?.connected && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                Connected
              </span>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                Zero-Token Sheet Connection (Recommended)
              </p>
              <button
                type="button"
                disabled={gwBusy !== null}
                onClick={async () => {
                  setGwBusy('save');
                  setSettingsErr('');
                  try {
                    const nextGw = await provisionGoogleSheet(brand.id);
                    if (nextGw.spreadsheetUrl || nextGw.spreadsheetId) {
                      setSheetInput(nextGw.spreadsheetUrl || nextGw.spreadsheetId || '');
                    }
                    setGwAutoSheets(true);
                    setGwAutoBriefs(true);
                    showToast({ message: `Created & connected Google Sheet for ${brand.name}.` });
                  } catch (err) {
                    setSettingsErr(
                      err instanceof Error
                        ? `${err.message} — Or create a blank Sheet in drive.google.com, share it as Editor with 205262658166-compute@developer.gserviceaccount.com, and paste its URL below.`
                        : 'Could not auto-create Sheet.',
                    );
                  } finally {
                    setGwBusy(null);
                  }
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Auto-Create &amp; Connect Sheet
              </button>
            </div>
            <p className="text-xs text-emerald-950">
              Or share any existing Google Sheet as <strong>Editor</strong> with our Brand Studio bot email (no OAuth tokens needed for Sheets sync):
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800">
                205262658166-compute@developer.gserviceaccount.com
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText('205262658166-compute@developer.gserviceaccount.com').catch(() => {});
                  showToast({ message: 'Copied Brand Studio Google Sheets bot email.' });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
              >
                <Copy className="h-3 w-3" /> Copy bot email
              </button>
            </div>
          </div>

          <Field
            label="Google Sheet URL or Spreadsheet ID (Reports, Posts & Reels, Articles, Content Briefs)"
            helpId="settings.gwSheet"
            showHelpIcons={showHelpIcons}
            hint="Paste the full docs.google.com/spreadsheets/d/... link or just the Spreadsheet ID."
          >
            <input
              type="text"
              placeholder={HELP_TEXT['settings.gwSheet'].placeholder}
              value={sheetInput}
              onChange={(e) => setSheetInput(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field
            label="Google Drive Folder URL or Folder ID (stores Images & Clips / Reels)"
            helpId="settings.gwDrive"
            showHelpIcons={showHelpIcons}
            hint="Paste drive.google.com/drive/folders/... link or Folder ID. Subfolders Images and Clips & Reels are created automatically."
          >
            <input
              type="text"
              placeholder={HELP_TEXT['settings.gwDrive'].placeholder}
              value={driveInput}
              onChange={(e) => setDriveInput(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50 p-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              Google OAuth &amp; Cloud AI Credentials (Stored Encrypted in Secret Store)
            </p>
            <Field label="Google OAuth Refresh Token" helpId="settings.gwRefreshToken" showHelpIcons={showHelpIcons}>
              <input
                type="password"
                placeholder={
                  brand.googleWorkspace?.lastFourRefresh
                    ? `Google OAuth Refresh Token saved (••••${brand.googleWorkspace.lastFourRefresh}) — paste to replace`
                    : HELP_TEXT['settings.gwRefreshToken'].placeholder
                }
                value={gwRefreshToken}
                onChange={(e) => setGwRefreshToken(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm"
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Google OAuth Client ID (optional)" helpId="settings.gwClientId" showHelpIcons={showHelpIcons}>
                <input
                  type="text"
                  placeholder={HELP_TEXT['settings.gwClientId'].placeholder}
                  value={gwClientId}
                  onChange={(e) => setGwClientId(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm"
                />
              </Field>
              <Field label="Google OAuth Client Secret (optional)" helpId="settings.gwClientSecret" showHelpIcons={showHelpIcons}>
                <input
                  type="password"
                  placeholder={HELP_TEXT['settings.gwClientSecret'].placeholder}
                  value={gwClientSecret}
                  onChange={(e) => setGwClientSecret(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm"
                />
              </Field>
            </div>
            <Field
              label="Optional Gemini API Key (24x7 Cloud AI)"
              helpId="settings.gwGeminiKey"
              showHelpIcons={showHelpIcons}
              hint="Note: Google may use free-tier Gemini API prompts to improve products. Use local PC CLI Bridge (Claude/Codex) for private drafts."
            >
              <input
                type="password"
                placeholder={
                  brand.googleWorkspace?.cloudAiConfigured
                    ? 'Gemini API Key saved — paste new key to replace (optional)'
                    : HELP_TEXT['settings.gwGeminiKey'].placeholder
                }
                value={gwGeminiKey}
                onChange={(e) => setGwGeminiKey(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm"
              />
            </Field>
          </div>

          <div className="space-y-2 text-sm font-semibold text-slate-800">
            <div className="flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-slate-500">
              <span>Automatic Sync Rules</span>
              <InfoTip helpId="settings.gwAutoToggles" label="Google Workspace auto-sync options" visible={showHelpIcons} />
            </div>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" checked={gwAutoSheets} onChange={(e) => setGwAutoSheets(e.target.checked)} />
              Auto-sync Reports, Posts &amp; Articles to Google Sheets (daily + on report generation)
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" checked={gwAutoDrive} onChange={(e) => setGwAutoDrive(e.target.checked)} />
              Auto-backup images, clips &amp; Reels to Google Drive
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" checked={gwAutoBriefs} onChange={(e) => setGwAutoBriefs(e.target.checked)} />
              Read Ready rows from Sheet &ldquo;Content Briefs&rdquo; tab when auto-generating
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={gwBusy !== null}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              {gwBusy === 'save' ? 'Saving…' : 'Save Google Workspace Config'}
            </button>

            {brand.googleWorkspace?.spreadsheetId && (
              <button
                type="button"
                disabled={gwBusy !== null}
                onClick={async () => {
                  setGwBusy('sheets');
                  setSettingsErr('');
                  try {
                    const summary = await syncBrandToGoogleSheets(brand.id);
                    showToast({
                      message: `Synced ${summary.reportsRows} report(s), ${summary.postsRows} post(s), and ${summary.articlesRows} article(s) to Google Sheets.`,
                    });
                  } catch (err) {
                    setSettingsErr(err instanceof Error ? err.message : 'Google Sheets sync failed.');
                  } finally {
                    setGwBusy(null);
                  }
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
              >
                <Table2 className="h-4 w-4 text-emerald-700" />
                {gwBusy === 'sheets' ? 'Syncing Sheets…' : 'Sync to Google Sheets'}
              </button>
            )}

            {brand.googleWorkspace?.driveFolderId && (
              <button
                type="button"
                disabled={gwBusy !== null}
                onClick={async () => {
                  setGwBusy('drive');
                  setSettingsErr('');
                  try {
                    const summary = await backupBrandMediaToGoogleDrive(brand.id);
                    showToast({
                      message: `Backed up ${summary.uploadedCount} media asset(s) to Google Drive.`,
                    });
                  } catch (err) {
                    setSettingsErr(err instanceof Error ? err.message : 'Google Drive backup failed.');
                  } finally {
                    setGwBusy(null);
                  }
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
              >
                <FolderUp className="h-4 w-4 text-sky-700" />
                {gwBusy === 'drive' ? 'Uploading to Drive…' : 'Backup Media to Drive'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAutoGen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
            >
              <Sparkles className="h-4 w-4" /> Auto-Generate Posts &amp; Article
            </button>

            {brand.googleWorkspace?.connected && (
              <button
                type="button"
                onClick={async () => {
                  await disconnectGoogleWorkspace(brand.id);
                  showToast({ message: `Disconnected Google Workspace for ${brand.name}.` });
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800 hover:bg-rose-100"
              >
                <Unlink className="h-4 w-4" /> Disconnect
              </button>
            )}
          </div>

          {(brand.googleWorkspace?.spreadsheetUrl || brand.googleWorkspace?.driveFolderUrl) && (
            <div className="flex flex-wrap gap-3 border-t border-stone-100 pt-3 text-xs font-bold">
              {brand.googleWorkspace.spreadsheetUrl && (
                <a
                  href={brand.googleWorkspace.spreadsheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-800 hover:underline"
                >
                  Open Google Sheet <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {brand.googleWorkspace.driveFolderUrl && (
                <a
                  href={brand.googleWorkspace.driveFolderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-800 hover:underline"
                >
                  Open Google Drive Folder <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
        </form>
      )}

      {showAutoGen && <AutoGenerateModal onClose={() => setShowAutoGen(false)} />}

      {/* Report emails & Domain Mail Automation */}
      {currentSection === 'emails' && brand && (
        <form onSubmit={handleSaveEmails} className="max-w-2xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <h2 className="text-lg font-extrabold text-slate-900">Domain Mail &amp; Automated Reports — {brand.name}</h2>
              <InfoTip helpId="settings.reportEmails" label="Monthly report emails" visible={showHelpIcons} />
            </div>
            {brand.mailConfig?.configured && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                {brand.mailConfig.provider === 'godaddy_smtp' ? 'GoDaddy Domain SMTP Connected' : `${brand.mailConfig.provider} Connected`}
              </span>
            )}
          </div>

          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-950 space-y-1">
            <p className="font-bold">Domain Mail DNS Status (`futurevisioncomputers.com`)</p>
            <p>
              MX points to GoDaddy (`smtp.secureserver.net`) with strict `v=spf1 include:secureserver.net -all` and `p=reject` DMARC. Choose{' '}
              <strong>GoDaddy Domain SMTP</strong> below with your `@futurevisioncomputers.com` mailbox so emails pass SPF/DMARC out of the box.
            </p>
          </div>

          <Field
            label="Report email recipients (Daily / Weekly Monday Digest / Monthly ROI)"
            helpId="settings.emailRecipients"
            showHelpIcons={showHelpIcons}
            hint="Comma-separated addresses receiving Monday 9:00 AM IST weekly digests and 1st-of-month ROI reports."
          >
            <input
              type="text"
              placeholder={HELP_TEXT['settings.emailRecipients'].placeholder}
              value={recipientsInput}
              onChange={(e) => setRecipientsInput(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field label="Email delivery channel" helpId="settings.emailMode" showHelpIcons={showHelpIcons}>
            <select
              value={emailMode}
              onChange={(e) => setEmailMode(e.target.value as 'none' | 'godaddy_smtp' | 'resend' | 'webhook')}
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
            >
              <option value="none">Keep existing server config / Recipients only</option>
              <option value="godaddy_smtp">GoDaddy / Titan Domain SMTP (smtpout.secureserver.net:465)</option>
              <option value="resend">Resend API (requires Resend SPF + DKIM in DNS)</option>
              <option value="webhook">Custom HTTPS Webhook (Make / Zapier / Apps Script)</option>
            </select>
          </Field>

          {emailMode === 'godaddy_smtp' && (
            <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Quick SMTP Presets:</span>
                <button
                  type="button"
                  onClick={() => {
                    setSmtpHost('smtpout.secureserver.net');
                    setSmtpPort('465');
                    if (!replyTo) setReplyTo('siddhuparakh2006@gmail.com');
                    if (brand.id === 'futurevision' && !smtpUser) {
                      setSmtpUser('report@futurevisioncomputers.com');
                      setFromEmail('report@futurevisioncomputers.com');
                    } else if (brand.id === 'nerdit' && !smtpUser) {
                      setSmtpUser('admin@nerdit.in');
                      setFromEmail('admin@nerdit.in');
                    }
                  }}
                  className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-900 hover:bg-sky-100"
                >
                  GoDaddy Titan Relay (`smtpout.secureserver.net:465`)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSmtpHost('smtp.titan.email');
                    setSmtpPort('465');
                    if (!replyTo) setReplyTo('siddhuparakh2006@gmail.com');
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-stone-100"
                >
                  Direct Titan Host (`smtp.titan.email:465`)
                </button>
              </div>
              <p className="text-[11px] text-slate-600">
                GoDaddy-provisioned Titan mailboxes connect via <strong>`smtpout.secureserver.net` (Port `465` SSL)</strong> with your full domain mailbox email and password.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
              <Field label="SMTP Host" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
                <input
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="smtpout.secureserver.net"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm"
                />
              </Field>
              <Field label="SMTP Port (465 SSL)" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
                <input
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(e.target.value)}
                  placeholder="465"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm"
                />
              </Field>
              <Field label="Domain Mailbox Email (SMTP Username)" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
                <input
                  type="email"
                  value={smtpUser}
                  onChange={(e) => {
                    setSmtpUser(e.target.value);
                    if (!fromEmail) setFromEmail(e.target.value);
                  }}
                  placeholder={brand.id === 'nerdit' ? 'admin@nerdit.in' : 'report@futurevisioncomputers.com'}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm"
                />
              </Field>
              <Field label="Mailbox Password (leave blank to keep saved)" helpId="settings.emailSecret" showHelpIcons={showHelpIcons}>
                <input
                  type="password"
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm"
                />
              </Field>
              </div>
            </div>
          )}

          {emailMode === 'webhook' && (
            <Field label="Webhook HTTPS URL" helpId="settings.emailWebhook" showHelpIcons={showHelpIcons}>
              <input
                type="url"
                placeholder={HELP_TEXT['settings.emailWebhook'].placeholder}
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>
          )}

          {(emailMode === 'resend' || emailMode === 'godaddy_smtp') && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Sender Name" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
                <input
                  type="text"
                  placeholder={brand.name}
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <Field label="From Email" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
                <input
                  type="text"
                  placeholder="info@futurevisioncomputers.com"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <Field label="Reply-To Email (optional)" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
                <input
                  type="email"
                  placeholder="siddhuparakh2006@gmail.com"
                  value={replyTo}
                  onChange={(e) => setReplyTo(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Custom Email Signature (HTML — appended to Reports &amp; Promo Mail)
              </label>
              <button
                type="button"
                onClick={() => {
                  const isNerdit = brand.id === 'nerdit';
                  const isFv = brand.id === 'futurevision';
                  const accent = isFv ? '#b91c1c' : brand.creative?.primaryColor || '#0f766e';
                  const titleColor = isNerdit ? '#003b6c' : isFv ? '#0f2747' : accent;
                  const site = brand.website || (isNerdit ? 'https://nerdit.in' : 'https://futurevisioncomputers.com');
                  const branches = isFv
                    ? '3 Surat Centres · Vesu · Citylight · Pal (Since 2006)'
                    : isNerdit
                      ? 'Python · Agentic AI · Data Analytics · Digital Marketing'
                      : brand.branches || 'Surat · Official Brand Channel';
                  const logoUrl = isFv
                    ? 'https://futurevisioncomputers.com/assets/logo.webp'
                    : isNerdit
                      ? 'https://nerdit.in/nerdit-logo.png'
                      : '';
                  const contactMail = fromEmail || (isNerdit ? 'admin@nerdit.in' : 'report@futurevisioncomputers.com');
                  const replyAddress = replyTo || 'siddhuparakh2006@gmail.com';
                  const waDigits = (brand.whatsappNumber || (isFv ? '919825771678' : '')).replace(/\D/g, '');
                  const waLink = waDigits
                    ? ` &nbsp;|&nbsp; <a href="https://wa.me/${waDigits}" style="color:#0f766e;font-weight:700;text-decoration:none;">WhatsApp: +${waDigits.slice(0, 2)} ${waDigits.slice(2)}</a>`
                    : '';
                  setSignatureHtml(
                    `<table cellpadding="0" cellspacing="0" border="0" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#0f172a;max-width:520px;border-left:4px solid ${accent};padding-left:14px;">` +
                      (logoUrl
                        ? `<tr><td style="padding-bottom:6px;"><img src="${logoUrl}" alt="${brand.name}" height="34" style="display:block;border:0;height:34px;width:auto;" /></td></tr>`
                        : '') +
                      `<tr><td style="line-height:1.55;">` +
                      `<strong style="font-size:15px;color:${titleColor};">${brand.name}</strong><br/>` +
                      `<span style="color:#475569;font-size:12px;">${branches}</span><br/>` +
                      `<a href="${site}" style="color:${accent};font-weight:700;text-decoration:none;">${site.replace(/^https?:\/\//, '')}</a>${waLink}<br/>` +
                      `<span style="color:#64748b;font-size:12px;">Email: <a href="mailto:${contactMail}" style="color:#334155;text-decoration:none;">${contactMail}</a> · Reply-To: <a href="mailto:${replyAddress}" style="color:#334155;text-decoration:none;">${replyAddress}</a></span>` +
                      `</td></tr></table>`,
                  );
                }}
                className="rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-900 hover:bg-teal-100"
              >
                Load Brand Signature Template
              </button>
            </div>
            <textarea
              rows={4}
              aria-label="Custom Email Signature HTML"
              value={signatureHtml}
              onChange={(e) => setSignatureHtml(e.target.value)}
              placeholder="Paste custom HTML signature or click 'Load Brand Signature Template' above..."
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-mono"
            />
          </div>

          {(emailMode === 'resend' || emailMode === 'webhook') && (
            <Field
              label={emailMode === 'resend' ? 'Resend API Key' : 'Optional Bearer Secret'}
              helpId="settings.emailSecret"
              showHelpIcons={showHelpIcons}
            >
              <input
                type="password"
                placeholder={emailMode === 'resend' ? 'Paste Resend API Key (re_...)' : HELP_TEXT['settings.emailSecret'].placeholder}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>
          )}

          <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs font-semibold text-slate-800">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={weeklyDigestOn}
                onChange={(e) => setWeeklyDigestOn(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              <span>Send Monday 9:00 AM IST Weekly Performance &amp; Token-Health Digest</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={monthlyReportOn}
                onChange={(e) => setMonthlyReportOn(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              <span>Send 1st-of-month Full Client ROI Snapshot Report</span>
            </label>
            <label className="flex flex-wrap items-center gap-2 pt-1 border-t border-stone-200">
              <span>Most mails a day</span>
              <input
                type="number"
                min={1}
                max={5000}
                value={dailyMailCap}
                onChange={(e) => setDailyMailCap(e.target.value)}
                className="w-24 rounded-lg border border-stone-300 bg-white px-2 py-1"
              />
              <span className="font-normal text-slate-600">
                All mail from this brand counts: reports, alerts, tests and newsletters. Newsletters past the limit send the next day.
              </span>
            </label>
            {emailMode !== 'none' && (
              <label className="flex items-center gap-2 pt-1 border-t border-stone-200">
                <input
                  type="checkbox"
                  checked={applyToAllBrands}
                  onChange={(e) => setApplyToAllBrands(e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
                <span>Also apply this SMTP / Mail channel &amp; Reply-To to all active brands (for automated Reports)</span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={emailSaving}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {emailSaving ? 'Saving…' : 'Save report email settings'}
            </button>
            <button
              type="button"
              disabled={emailTesting || !brand.mailConfig?.configured}
              onClick={async () => {
                setEmailTesting(true);
                setSettingsErr('');
                try {
                  const res = await testMailConfig(brand.id);
                  showToast({ message: `Test email sent to ${res.sentTo.join(', ')}.` });
                } catch (err) {
                  setSettingsErr(err instanceof Error ? err.message : 'Test mail failed.');
                } finally {
                  setEmailTesting(false);
                }
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-45"
            >
              <Mail className="h-4 w-4" />
              {emailTesting ? 'Sending test…' : 'Send Test Email'}
            </button>
          </div>
        </form>
      )}

      {/* Paid Ads, GA4 & Tag Manager Native Analytics (inside Tab 4 Optional Integrations) */}
      {resolvedTopTab === 'advanced' && activeIntegrationCard === 'analytics' && brand && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPaSaving(true);
            setSettingsErr('');
            try {
              const cleanCurrency = (paCurrency.trim() || 'INR').toUpperCase();
              if (!/^[A-Z]{3}$/.test(cleanCurrency)) {
                throw new Error('Currency must be a 3-letter ISO code (e.g. INR, USD).');
              }
              await savePaidAnalyticsConfig(brand.id, {
                metaAdAccountId: paMetaActId.trim(),
                ...(paMetaTok.trim() ? { metaAccessToken: paMetaTok.trim() } : {}),
                ...(paClearMetaTok ? { clearMetaAccessToken: true } : {}),
                ga4PropertyId: paGa4Id.trim(),
                gtmContainerId: paGtmId.trim(),
                gtmContainerPath: paGtmPath.trim(),
                googleAdsCustomerId: paGadsCustId.trim(),
                ...(paGadsDevTok.trim() ? { googleAdsDeveloperToken: paGadsDevTok.trim() } : {}),
                ...(paClearGadsTok ? { clearGoogleAdsDeveloperToken: true } : {}),
                currency: cleanCurrency,
                targetCpa: paTargetCpa.trim() ? Number(paTargetCpa) : null,
                wasteMinSpend: Number(paWasteMin) || 500,
              });
              setPaMetaTok('');
              setPaGadsDevTok('');
              setPaClearMetaTok(false);
              setPaClearGadsTok(false);
              showToast({ message: `Saved Ads & Tracking config for ${brand.name}.` });
            } catch (err) {
              setSettingsErr(err instanceof Error ? err.message : 'Failed to save Ads & Tracking settings.');
            } finally {
              setPaSaving(false);
            }
          }}
          className="max-w-2xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Native Ads, GA4 &amp; Tag Manager — {brand.name}</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Built directly into Brand Studio (\$0/month): calculates spend, conversions, CPA, ROAS, wasted spend cuts &amp; tracking audits.
              </p>
            </div>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">Native (\$0)</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Meta Ad Account ID (`act_...`)" helpId="settings.reportEmails" showHelpIcons={showHelpIcons}>
              <input
                aria-label="Meta Ad Account ID"
                placeholder="e.g. act_1234567890"
                value={paMetaActId}
                onChange={(e) => setPaMetaActId(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
            </Field>
            <Field label="Meta Ads Token (`ads_read` — blank uses FB Page token)" helpId="settings.emailSecret" showHelpIcons={showHelpIcons}>
              <input
                type="password"
                placeholder="Optional User / System User token with ads_read"
                value={paMetaTok}
                onChange={(e) => {
                  setPaMetaTok(e.target.value);
                  if (e.target.value) setPaClearMetaTok(false);
                }}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
              {brand.paidAnalytics?.metaConnected && (
                <label className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-rose-700">
                  <input
                    type="checkbox"
                    checked={paClearMetaTok}
                    onChange={(e) => setPaClearMetaTok(e.target.checked)}
                    className="h-3.5 w-3.5 accent-rose-600"
                  />
                  <span>Remove saved Meta Ads token on save</span>
                </label>
              )}
            </Field>
            <Field label="GA4 Property ID" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
              <input
                aria-label="GA4 Property ID"
                placeholder="e.g. 412345678"
                value={paGa4Id}
                onChange={(e) => setPaGa4Id(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
            </Field>
            <Field label="GTM Container ID (`GTM-...`)" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
              <input
                aria-label="GTM Container ID"
                placeholder="e.g. GTM-XXXXXXX"
                value={paGtmId}
                onChange={(e) => setPaGtmId(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
            </Field>
            <Field label="GTM Container API Path (optional)" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
              <input
                placeholder="accounts/123/containers/456"
                value={paGtmPath}
                onChange={(e) => setPaGtmPath(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
            </Field>
            <Field label="Google Ads Customer ID (optional)" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
              <input
                placeholder="e.g. 123-456-7890"
                value={paGadsCustId}
                onChange={(e) => setPaGadsCustId(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
            </Field>
            <Field label="Google Ads Developer Token (optional)" helpId="settings.emailSecret" showHelpIcons={showHelpIcons}>
              <input
                type="password"
                placeholder="Paste Google Ads Developer Token (needs Basic access for live accounts)"
                value={paGadsDevTok}
                onChange={(e) => {
                  setPaGadsDevTok(e.target.value);
                  if (e.target.value) setPaClearGadsTok(false);
                }}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
              {brand.paidAnalytics?.googleAdsConnected && (
                <label className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-rose-700">
                  <input
                    type="checkbox"
                    checked={paClearGadsTok}
                    onChange={(e) => setPaClearGadsTok(e.target.checked)}
                    className="h-3.5 w-3.5 accent-rose-600"
                  />
                  <span>Remove saved Google Ads developer token on save</span>
                </label>
              )}
            </Field>
            <Field label="Currency & Target CPA / Waste Threshold" helpId="settings.emailFrom" showHelpIcons={showHelpIcons}>
              <div className="grid grid-cols-3 gap-2">
                <input
                  aria-label="Ad Currency"
                  value={paCurrency}
                  onChange={(e) => setPaCurrency(e.target.value)}
                  placeholder="INR"
                  className="rounded-xl border border-stone-300 px-2.5 py-2 text-xs font-bold"
                />
                <input
                  type="number"
                  aria-label="Target CPA"
                  value={paTargetCpa}
                  onChange={(e) => setPaTargetCpa(e.target.value)}
                  placeholder="Target CPA"
                  className="rounded-xl border border-stone-300 px-2.5 py-2 text-xs"
                />
                <input
                  type="number"
                  aria-label="Min Waste Threshold"
                  value={paWasteMin}
                  onChange={(e) => setPaWasteMin(e.target.value)}
                  placeholder="Min Waste"
                  className="rounded-xl border border-stone-300 px-2.5 py-2 text-xs"
                />
              </div>
            </Field>
          </div>

          <button
            type="submit"
            disabled={paSaving}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {paSaving ? 'Saving…' : 'Save Ads & Tracking settings'}
          </button>
        </form>
      )}

      {/* Server usage & free limits (inside Tab 4, Admins only) */}
      {resolvedTopTab === 'advanced' && activeIntegrationCard === 'usage' && canManageUsers && <ServerUsagePanel />}
      {resolvedTopTab === 'advanced' && activeIntegrationCard === 'activity' && canManageUsers && <ActivityLogPanel />}

      {/* System (inside Tab 4 Optional Integrations) */}
      {resolvedTopTab === 'advanced' && activeIntegrationCard === 'system' && (
        <div className="max-w-2xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-6">
          <div className="flex items-center gap-1">
            <h2 className="text-lg font-extrabold text-slate-900">System &amp; Local AI Bridge</h2>
            <InfoTip helpId="settings.systemBridge" label="System & AI bridge" visible={showHelpIcons} />
          </div>

          <div className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs text-slate-700">
            <p className="font-extrabold text-slate-900">Writing: on the PC only</p>
            <p>Articles and posts are written on the owner's PC by Claude Code or Codex (CLI Bridge), or come from the plugin pack. The cloud writes nothing.</p>
          </div>

          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
              firebaseReady
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            <span className="inline-flex items-center gap-2 font-bold">
              <Database className="h-4 w-4" />
              {firebaseReady ? 'Firebase Cloud Connected' : 'Local Browser Demo Mode (No Firebase)'}
            </span>
            {!firebaseReady && (
              <button
                type="button"
                onClick={() => {
                  resetLocalDemo();
                  showToast({ message: 'Local demo data reset back to starter workspace.' });
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset demo data
              </button>
            )}
          </div>

          <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-extrabold text-slate-900">Local LLM CLI Bridge</p>
                <p className="text-xs text-slate-500">Run <code>npm run cli-bridge</code> locally to enable Write with AI.</p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  cliBridgeOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-slate-700'
                }`}
              >
                {cliBridgeOnline
                  ? `Connected (${cliBridgePreferredProvider === 'auto' ? cliBridgeProvider || 'CLI' : cliBridgePreferredProvider})`
                  : 'Offline'}
              </span>
            </div>

            <Field label="Local AI CLI Provider" helpId="settings.systemBridge" showHelpIcons={showHelpIcons}>
              <select
                aria-label="Local AI CLI Provider"
                value={cliBridgePreferredProvider}
                onChange={(e) => setCliBridgePreferredProvider(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
              >
                <option value="auto">
                  Auto {cliBridgeProvider ? `(default: ${cliBridgeProvider})` : '(gemini -> codex -> claude)'}
                </option>
                {(['gemini', 'codex', 'claude'] as const).map((p) => {
                  const detected = cliBridgeAvailableProviders.includes(p);
                  return (
                    <option key={p} value={p}>
                      {p} {cliBridgeOnline ? (detected ? '(detected)' : '(not on PATH)') : ''}
                    </option>
                  );
                })}
              </select>
            </Field>

            <Field label="Local Bridge URL" helpId="settings.bridgeUrl" showHelpIcons={showHelpIcons}>
              <input
                value={bridgeDraftUrl}
                onChange={(e) => setBridgeDraftUrl(e.target.value)}
                placeholder={HELP_TEXT['settings.bridgeUrl'].placeholder}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
              />
            </Field>

            <button
              type="button"
              disabled={checkingBridge}
              onClick={async () => {
                setCheckingBridge(true);
                setCliBridgeUrl(bridgeDraftUrl);
                const ok = await checkCliBridge(bridgeDraftUrl);
                setCheckingBridge(false);
                showToast({
                  message: ok ? 'CLI Bridge is online and ready.' : 'CLI Bridge is offline — start npm run cli-bridge first.',
                });
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${checkingBridge ? 'animate-spin' : ''}`} />
              {checkingBridge ? 'Checking…' : 'Save & test bridge'}
            </button>

            {canManageUsers && (
              <div className="space-y-2 border-t border-stone-200 pt-4">
                <p className="text-sm font-extrabold text-slate-900">PC daily writer</p>
                <p className="text-xs text-slate-500">
                  The PC writes each brand's daily article at 11:00 IST and saves it here for approval. Connect it once;
                  connecting again replaces the old key.
                </p>
                {pcStatus && (
                  <p
                    className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold ${
                      pcStatus.tone === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : pcStatus.tone === 'warn'
                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                          : 'border-stone-200 bg-stone-50 text-slate-700'
                    }`}
                  >
                    {pcStatus.tone === 'ok' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Connected" />
                    ) : (
                      <span aria-hidden className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${pcStatus.tone === 'warn' ? 'bg-amber-500' : 'bg-stone-400'}`} />
                    )}
                    {pcStatus.text}
                  </p>
                )}
                <button
                  type="button"
                  disabled={pcWriterBusy}
                  onClick={async () => {
                    setPcWriterBusy(true);
                    setPcWriterToken('');
                    try {
                      const res = await connectPcWriter();
                      if (res.token) setPcWriterToken(res.token);
                      showToast({ message: res.message });
                    } catch (err) {
                      showToast({ message: err instanceof Error ? err.message : 'Could not connect the PC writer.' });
                    } finally {
                      setPcWriterBusy(false);
                    }
                  }}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
                >
                  {pcWriterBusy ? 'Connecting…' : 'Connect PC daily writer'}
                </button>
                {pcWriterToken && (
                  <p className="break-all rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                    Shown once. On the PC, set BRAND_STUDIO_BRIDGE_TOKEN={pcWriterToken}
                  </p>
                )}

                <div className="mt-3 space-y-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-slate-900">Auto Background Jobs (Token Saver)</p>
                      <p className="text-[11px] text-slate-500">
                        Pause unattended auto-pickups by the PC helper to save Claude/Gemini/Canva quota. Manual Run buttons still work.
                      </p>
                    </div>
                  </div>
                  {(() => {
                    const globalPaused = Boolean(pcSignal?.autoQueuePaused ?? studioPcStatus.autoQueuePaused);
                    const pausedList = pcSignal?.pausedBrands ?? studioPcStatus.pausedBrands ?? [];
                    const applyQueueCfg = async (nextGlobal: boolean, nextBrands: string[]) => {
                      setQueueCfgBusy(true);
                      try {
                        const saved = await savePcQueueConfig({ autoQueuePaused: nextGlobal, pausedBrands: nextBrands });
                        setPcSignal((prev) =>
                          prev
                            ? { ...prev, autoQueuePaused: saved.autoQueuePaused, pausedBrands: saved.pausedBrands }
                            : { online: studioPcStatus.online, seenAt: studioPcStatus.seenAt, canvaConnected: studioPcStatus.canvaConnected, autoQueuePaused: saved.autoQueuePaused, pausedBrands: saved.pausedBrands },
                        );
                        showToast({
                          message: saved.autoQueuePaused
                            ? 'Unattended auto-queue paused globally (manual Run only).'
                            : saved.pausedBrands.length > 0
                              ? `Auto-queue paused for ${saved.pausedBrands.length} brand(s).`
                              : 'Unattended auto-queue active for all brands.',
                        });
                      } catch (err) {
                        showToast({ message: err instanceof Error ? err.message : 'Failed to save auto-queue setting.' });
                      } finally {
                        setQueueCfgBusy(false);
                      }
                    };
                    return (
                      <div className="space-y-2">
                        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-slate-800">
                          <input
                            type="checkbox"
                            disabled={queueCfgBusy}
                            checked={globalPaused}
                            onChange={(e) => void applyQueueCfg(e.target.checked, pausedList)}
                            className="h-4 w-4 rounded border-stone-300 text-slate-900"
                          />
                          <span>Pause all unattended background jobs (Manual Run only)</span>
                        </label>
                        {!globalPaused && visibleBrands.length > 0 && (
                          <div className="flex flex-wrap gap-3 pt-1">
                            {visibleBrands.map((b) => {
                              const isPaused = pausedList.includes(b.id);
                              return (
                                <label key={b.id} className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
                                  <input
                                    type="checkbox"
                                    disabled={queueCfgBusy}
                                    checked={isPaused}
                                    onChange={(e) => {
                                      const nextBrands = e.target.checked
                                        ? Array.from(new Set([...pausedList, b.id]))
                                        : pausedList.filter((id) => id !== b.id);
                                      void applyQueueCfg(globalPaused, nextBrands);
                                    }}
                                    className="h-3.5 w-3.5 rounded border-stone-300 text-slate-900"
                                  />
                                  <span>Pause {b.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
