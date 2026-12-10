import { useEffect, useState } from 'react';
import {
  DAYS_OF_WEEK,
  SOCIAL_PLATFORMS,
  type BrandCreativeProfile,
  type BrandRulebook,
  type ChecklistItem,
  type DayOfWeek,
  type PlatformRulebook,
  type SocialPlatform,
  type WebsiteCmsType,
} from '@brand-studio/shared';
import { CheckCircle2, Save } from 'lucide-react';
import { InfoTip } from '../components/ui/InfoTip';
import { useStudio } from '../context/StudioContext';

import {
  BookOpenCheck,
  CalendarClock,
  Camera,
  Code2,
  Film,
  Globe,
  Image,
  Layers,
  Music,
  Palette,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Volume2,
} from 'lucide-react';
import { InteractiveRuleBuilder } from '../components/interactive/InteractiveRuleBuilder';
import {
  InteractiveOptionCards,
  InteractiveToggleCard,
  WorkflowRoutePreview,
  type OptionCardSpec,
} from '../components/interactive/StudioOptionCards';

type SettingsTab = 'identity' | 'formats' | 'schedule' | 'platforms' | 'safety';

const DESIGN_TOOL_CARDS: OptionCardSpec<BrandCreativeProfile['designTool']>[] = [
  {
    value: 'canva',
    title: 'Canva Fresh Templates',
    shortDesc: 'Edits graphics & carousels from freshly launched Canva templates.',
    whenToChoose: 'Best for educational cards, coaching institutes, and multi-slide graphic carousels.',
    outcomeBadge: 'Template Graphics',
    outcomeTone: 'teal',
    avoidNote: 'Brands that rely exclusively on unedited garment/product photography.',
    icon: <Palette className="h-4 w-4" />,
  },
  {
    value: 'product_frame',
    title: 'Product Frame Lookbook',
    shortDesc: 'Showcases real product photos inside clean minimal studio borders.',
    whenToChoose: 'Best for ethnic wear, sarees, jewellery, and retail items where authenticity sells.',
    outcomeBadge: 'Real Photos First',
    outcomeTone: 'emerald',
    avoidNote: 'Software or abstract tech brands with no physical product.',
    icon: <Camera className="h-4 w-4" />,
  },
  {
    value: 'figma',
    title: 'Figma Component Sync',
    shortDesc: 'Produces crisp product UI frames and system diagrams from Figma.',
    whenToChoose: 'Best for SaaS tools, apps, and developer platforms.',
    outcomeBadge: 'UI & Diagrams',
    outcomeTone: 'indigo',
    icon: <Layers className="h-4 w-4" />,
  },
  {
    value: 'video_studio',
    title: 'Video / Reel Studio',
    shortDesc: 'Optimizes the workflow for vertical 9:16 Reels, Shorts, and presenter clips.',
    whenToChoose: 'Best when 70%+ of your calendar is short video content.',
    outcomeBadge: '9:16 Video First',
    outcomeTone: 'amber',
    icon: <Film className="h-4 w-4" />,
  },
];

const INTEREST_SKILL_CARDS: OptionCardSpec<BrandCreativeProfile['interestSkill']>[] = [
  {
    value: 'interest-fashion-ethnic',
    title: 'Fashion & Ethnic',
    shortDesc: 'Focuses on fabric craft, festive styling, and WhatsApp catalogue enquiries.',
    whenToChoose: 'Use for boutique fashion, ethnic wear, and festive retail.',
    outcomeBadge: 'Ethnic & Festive',
    outcomeTone: 'indigo',
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    value: 'interest-edtech-career',
    title: 'EdTech & Career',
    shortDesc: 'Focuses on batch announcements, roadmaps, salary guides, and admissions.',
    whenToChoose: 'Use for training institutes, bootcamps, and career portals.',
    outcomeBadge: 'Career & Admissions',
    outcomeTone: 'teal',
    icon: <BookOpenCheck className="h-4 w-4" />,
  },
  {
    value: 'interest-local-retail-d2c',
    title: 'Local Retail & D2C',
    shortDesc: 'Drives walk-ins, Google Maps engagement, and seasonal offers.',
    whenToChoose: 'Use for city showrooms, local D2C stores, and service centres.',
    outcomeBadge: 'Walk-ins & Offers',
    outcomeTone: 'amber',
    icon: <Store className="h-4 w-4" />,
  },
  {
    value: 'interest-b2b-tech-services',
    title: 'B2B & Tech Services',
    shortDesc: 'Emphasizes LinkedIn authority, case studies, and deep technical credibility.',
    whenToChoose: 'Use for software studios, agencies, and B2B consulting.',
    outcomeBadge: 'B2B Authority',
    outcomeTone: 'slate',
    icon: <Code2 className="h-4 w-4" />,
  },
];

const AUDIO_MODE_CARDS: OptionCardSpec<BrandRulebook['reels']['audioMode']>[] = [
  {
    value: 'manual_instagram_music',
    title: 'Manual IG Trending Music',
    shortDesc: 'Routes approved Reels to Poster Manual Queue so a person adds trending Instagram audio in-app.',
    whenToChoose: 'Pick when Reels rely on trending Bollywood/Instagram Reels songs (Meta API cannot attach IG music).',
    outcomeBadge: 'Routes to Poster Queue',
    outcomeTone: 'indigo',
    avoidNote: 'You want 100% hands-free automated publishing without human upload.',
    icon: <Music className="h-4 w-4" />,
  },
  {
    value: 'royalty_free_mux',
    title: 'Auto-Mux Royalty-Free Track',
    shortDesc: 'Reels already include licensed/royalty-free background audio in the video file.',
    whenToChoose: 'Pick when you want approved Reels to auto-publish on schedule without waiting for a Poster.',
    outcomeBadge: 'Auto-Publishes on Schedule',
    outcomeTone: 'teal',
    avoidNote: 'Your Reels need copyright Instagram in-app music.',
    icon: <Volume2 className="h-4 w-4" />,
  },
  {
    value: 'voiceover',
    title: 'Original Voiceover / Presenter',
    shortDesc: 'Reels feature spoken presenter commentary or educational narration.',
    whenToChoose: 'Pick for talking-head tutorials, founder stories, and product explainers.',
    outcomeBadge: 'Auto-Publishes on Schedule',
    outcomeTone: 'emerald',
    icon: <Film className="h-4 w-4" />,
  },
];

const CMS_TYPE_CARDS: OptionCardSpec<WebsiteCmsType>[] = [
  {
    value: 'none',
    title: 'No Website Connected',
    shortDesc: 'Articles stay inside Brand Studio and can be syndicated manually.',
    whenToChoose: 'Pick if this brand does not publish blog posts to its own domain yet.',
    outcomeBadge: 'Held / Syndication Only',
    outcomeTone: 'slate',
    icon: <Store className="h-4 w-4" />,
  },
  {
    value: 'github_pages',
    title: 'GitHub Pages Static Site',
    shortDesc: 'Commits approved markdown files directly to your static website repository.',
    whenToChoose: 'Pick for static Jekyll/Astro/HTML sites hosted on GitHub Pages.',
    outcomeBadge: 'Direct Git Commit',
    outcomeTone: 'teal',
    icon: <Code2 className="h-4 w-4" />,
  },
  {
    value: 'shopify_blog',
    title: 'Shopify Admin Blog',
    shortDesc: 'Publishes SEO articles directly into your Shopify store blog.',
    whenToChoose: 'Pick for retail brands running on Shopify.',
    outcomeBadge: 'Shopify Blog API',
    outcomeTone: 'emerald',
    icon: <ShoppingBag className="h-4 w-4" />,
  },
  {
    value: 'nerdit_firestore',
    title: 'NERDIT Drafts-Only Key',
    shortDesc: 'Sends article drafts via writer key without touching NERDIT database directly.',
    whenToChoose: 'Pick specifically for NERDIT blog editorial review workflow.',
    outcomeBadge: 'Drafts-Only API',
    outcomeTone: 'indigo',
    icon: <Globe className="h-4 w-4" />,
  },
  {
    value: 'wordpress_rest',
    title: 'WordPress REST API',
    shortDesc: 'Posts approved drafts to WordPress sites over REST.',
    whenToChoose: 'Pick for WordPress company blogs.',
    outcomeBadge: 'WP REST',
    outcomeTone: 'slate',
    icon: <Globe className="h-4 w-4" />,
  },
  {
    value: 'custom_webhook',
    title: 'Custom HTTPS Webhook',
    shortDesc: 'Sends structured article JSON payloads to any custom backend or Zapier/Make.',
    whenToChoose: 'Pick when you run a custom CMS or automation webhook.',
    outcomeBadge: 'HTTPS Webhook',
    outcomeTone: 'amber',
    icon: <Layers className="h-4 w-4" />,
  },
];

const DAY_SHORT: Record<DayOfWeek, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

export default function BrandSettingsPage() {
  const { visibleBrands, activeBrand, currentUser, updateBrand, showHelpIcons, showToast } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  const [activeSection, setActiveSection] = useState<SettingsTab>('identity');

  const [designTool, setDesignTool] = useState<BrandCreativeProfile['designTool']>('canva');
  const [colorMode, setColorMode] = useState<BrandCreativeProfile['colorMode']>('rotating_looks');
  const [primaryColor, setPrimaryColor] = useState('#0B1F3A');
  const [accentColor, setAccentColor] = useState('#14B8A6');
  const [headingFont, setHeadingFont] = useState('');
  const [designStyle, setDesignStyle] = useState('');
  const [interestSkill, setInterestSkill] = useState<BrandCreativeProfile['interestSkill']>('interest-edtech-career');
  const [allowAiProductImages, setAllowAiProductImages] = useState(true);
  const [bannedText, setBannedText] = useState('');
  const [cmsType, setCmsType] = useState<WebsiteCmsType>('none');
  const [cmsUrl, setCmsUrl] = useState('');
  const [website, setWebsite] = useState('');
  const [handle, setHandle] = useState('');

  const [maxHashtags, setMaxHashtags] = useState(12);
  const [postChecklist, setPostChecklist] = useState<ChecklistItem[]>([]);
  const [reelAudioMode, setReelAudioMode] = useState<BrandRulebook['reels']['audioMode']>('manual_instagram_music');
  const [reelMaxSec, setReelMaxSec] = useState(45);
  const [reelChecklist, setReelChecklist] = useState<ChecklistItem[]>([]);
  const [storySafeZone, setStorySafeZone] = useState('');
  const [storyChecklist, setStoryChecklist] = useState<ChecklistItem[]>([]);
  const [artMinWords, setArtMinWords] = useState(500);
  const [artMaxWords, setArtMaxWords] = useState(2000);
  const [artRequireSources, setArtRequireSources] = useState(true);
  const [artRequireCanonical, setArtRequireCanonical] = useState(true);
  const [artChecklist, setArtChecklist] = useState<ChecklistItem[]>([]);

  const [exactTimesText, setExactTimesText] = useState('');
  const [maxPostsPerDay, setMaxPostsPerDay] = useState(2);
  const [festivalExtraSlots, setFestivalExtraSlots] = useState(1);
  const [closedDays, setClosedDays] = useState<DayOfWeek[]>([]);
  const [minGapHours, setMinGapHours] = useState(6);

  const [platformRules, setPlatformRules] = useState<Partial<Record<SocialPlatform, PlatformRulebook>>>({});
  const [savedVersion, setSavedVersion] = useState<number | null>(null);

  useEffect(() => {
    if (!brand) return;
    setDesignTool(brand.creative.designTool);
    setColorMode(brand.creative.colorMode);
    setPrimaryColor(brand.creative.primaryColor);
    setAccentColor(brand.creative.accentColor);
    setHeadingFont(brand.creative.headingFont);
    setDesignStyle(brand.creative.designStyle);
    setInterestSkill(brand.creative.interestSkill);
    setAllowAiProductImages(brand.creative.allowAiProductImages);
    setBannedText(brand.creative.bannedPhrases.join(', '));
    setCmsType(brand.websiteCms.type);
    setCmsUrl(brand.websiteCms.endpointUrl ?? '');
    setWebsite(brand.website);
    setHandle(brand.handle);

    const rb = brand.creative.rulebook;
    setMaxHashtags(rb.posts.maxHashtags);
    setPostChecklist(rb.posts.manualChecklist);
    setReelAudioMode(rb.reels.audioMode);
    setReelMaxSec(rb.reels.maxSeconds);
    setReelChecklist(rb.reels.manualChecklist);
    setStorySafeZone(rb.stories.safeZoneNote);
    setStoryChecklist(rb.stories.manualChecklist);
    setArtMinWords(rb.articles.minWords);
    setArtMaxWords(rb.articles.maxWords);
    setArtRequireSources(rb.articles.requireSources);
    setArtRequireCanonical(rb.articles.requireCanonical);
    setArtChecklist(rb.articles.manualChecklist);

    setExactTimesText(rb.schedule.exactTimes.join(', '));
    setMaxPostsPerDay(rb.schedule.maxPostsPerDay);
    setFestivalExtraSlots(rb.schedule.festivalExtraSlots);
    setClosedDays(rb.schedule.closedDays);
    setMinGapHours(rb.schedule.minGapHours);
    setPlatformRules(rb.platforms ?? {});
    setSavedVersion(null);
  }, [brand]);

  if (!brand) return null;

  const csv = (text: string) =>
    text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  function toggleClosedDay(d: DayOfWeek) {
    setClosedDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  function updatePlatform(p: SocialPlatform, patch: Partial<PlatformRulebook>) {
    setPlatformRules((prev) => ({
      ...prev,
      [p]: { enabled: true, autoChecks: [], manualChecklist: [], ...(prev[p] ?? {}), ...patch },
    }));
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const nextVersion = (brand.creative.rulebook.version ?? 1) + 1;
    const now = new Date().toISOString();
    updateBrand(brand.id, {
      website: website.trim(),
      handle: handle.trim(),
      creative: {
        ...brand.creative,
        designTool,
        colorMode,
        primaryColor,
        accentColor,
        headingFont,
        designStyle,
        interestSkill,
        allowAiProductImages,
        bannedPhrases: csv(bannedText),
        rulebook: {
          version: nextVersion,
          updatedAt: now,
          updatedBy: currentUser.uid,
          posts: {
            ...brand.creative.rulebook.posts,
            maxHashtags: Number(maxHashtags) || 10,
            manualChecklist: postChecklist,
          },
          reels: {
            ...brand.creative.rulebook.reels,
            audioMode: reelAudioMode,
            maxSeconds: Number(reelMaxSec) || 45,
            manualChecklist: reelChecklist,
          },
          stories: {
            ...brand.creative.rulebook.stories,
            safeZoneNote: storySafeZone.trim(),
            manualChecklist: storyChecklist,
          },
          articles: {
            ...brand.creative.rulebook.articles,
            minWords: Number(artMinWords) || 0,
            maxWords: Number(artMaxWords) || 0,
            requireSources: artRequireSources,
            requireCanonical: artRequireCanonical,
            manualChecklist: artChecklist,
          },
          platforms: platformRules,
          schedule: {
            ...brand.creative.rulebook.schedule,
            exactTimes: csv(exactTimesText),
            maxPostsPerDay: Number(maxPostsPerDay) || 1,
            festivalExtraSlots: Number(festivalExtraSlots) || 0,
            closedDays,
            minGapHours: Number(minGapHours) || 1,
          },
        },
      },
      websiteCms: {
        ...brand.websiteCms,
        type: cmsType,
        endpointUrl: cmsUrl.trim() || undefined,
      },
    });
    setSavedVersion(nextVersion);
    showToast({ message: `Saved ${brand.name} brand rules (v${nextVersion}).` });
  }

  const exactTimesList = csv(exactTimesText);

  const tabs: { id: SettingsTab; label: string; hint: string; icon: typeof Palette }[] = [
    { id: 'identity', label: '1. Brand Style', hint: 'Colors, tone & adapter', icon: Palette },
    { id: 'formats', label: '2. Format Rules', hint: 'Posts, Reels, Stories', icon: Image },
    { id: 'schedule', label: '3. Schedule & Gaps', hint: 'Times & closed days', icon: CalendarClock },
    { id: 'platforms', label: '4. Per-Platform', hint: 'Channel overrides', icon: Layers },
    { id: 'safety', label: '5. Safety & CMS', hint: 'AI photo guard & blog', icon: ShieldCheck },
  ];

  return (
    <form onSubmit={save} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-stone-200 bg-white p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Brand style &amp; rules — {brand.name}</h2>
          <p className="text-sm text-slate-500">Version v{brand.creative.rulebook.version} · Every setting shows what it affects.</p>
        </div>
        <span className="inline-flex items-center gap-0.5">
          <button
            type="submit"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Save className="h-4 w-4" /> Save brand rules
          </button>
          <InfoTip helpId="settings.rulebookSave" label="Save brand rules" visible={showHelpIcons} />
        </span>
      </div>

      {savedVersion !== null && (
        <div className="studio-animate-in flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-sm font-bold text-emerald-900">
          <CheckCircle2 className="h-5 w-5 text-emerald-700" />
          Saved Rulebook v{savedVersion} for {brand.name}! All new proposals will check against this version.
        </div>
      )}

      {/* Interactive Section Tabs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition-all ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-stone-200 bg-white text-slate-700 hover:border-stone-300 hover:bg-stone-50'
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  active ? 'bg-teal-500 text-slate-950' : 'bg-stone-100 text-slate-600'
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-extrabold">{tab.label}</p>
                <p className={`text-[11px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>{tab.hint}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: BRAND STYLE & IDENTITY */}
      {activeSection === 'identity' && (
        <div className="studio-animate-in space-y-6 rounded-3xl border border-stone-200 bg-white p-6 lg:p-8">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs font-bold text-slate-700">
              Official Handle / Account
              <input
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="@brandhandle"
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Website URL (optional)
              <input
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://..."
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Primary Color
              <div className="mt-1.5 flex items-center gap-3 rounded-xl border border-stone-300 px-3 py-1.5">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-8 w-12 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-mono text-xs font-bold text-slate-700">{primaryColor}</span>
              </div>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Accent Color
              <div className="mt-1.5 flex items-center gap-3 rounded-xl border border-stone-300 px-3 py-1.5">
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-8 w-12 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-mono text-xs font-bold text-slate-700">{accentColor}</span>
              </div>
            </label>
          </div>

          <InteractiveOptionCards
            label="Design Tool Adapter"
            helperText="Tells the studio and AI assistants which visual pipeline this brand uses."
            value={designTool}
            onChange={setDesignTool}
            options={DESIGN_TOOL_CARDS}
            columns={2}
          />

          <InteractiveOptionCards
            label="Industry Playbook (Interest Skill)"
            helperText="Guides caption style, hook framing, and automated content drafting."
            value={interestSkill}
            onChange={setInterestSkill}
            options={INTEREST_SKILL_CARDS}
            columns={2}
          />
        </div>
      )}

      {/* SECTION 2: FORMAT RULES & CHECKLISTS */}
      {activeSection === 'formats' && (
        <div className="studio-animate-in space-y-6">
          {/* Reels Routing Highlight */}
          <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">Reels & Shorts Delivery Behavior</h2>
                <p className="text-sm text-slate-500">
                  Your audio choice determines whether approved Reels auto-publish or go to a human Poster.
                </p>
              </div>
              <label className="flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-2 text-xs font-bold text-slate-700">
                Max Duration (sec)
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={reelMaxSec}
                  onChange={(e) => setReelMaxSec(Number(e.target.value))}
                  className="w-20 rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-extrabold text-slate-900"
                />
              </label>
            </div>

            <InteractiveOptionCards
              label="Choose Reel Audio Mode"
              value={reelAudioMode}
              onChange={setReelAudioMode}
              options={AUDIO_MODE_CARDS}
              columns={3}
            />

            <WorkflowRoutePreview
              title="Resulting Reel Workflow for This Brand"
              steps={[
                { label: 'Creator Proposes Reel', detail: `Max ${reelMaxSec}s · Checked against Rulebook`, status: 'done' },
                { label: 'Manager Approves', detail: 'Confirms visual hook & caption quality', status: 'active' },
                reelAudioMode === 'manual_instagram_music'
                  ? {
                      label: 'Poster Manual Queue',
                      detail: 'Waits for human Poster to attach trending Instagram song & upload',
                      status: 'manual',
                    }
                  : {
                      label: 'Auto-Scheduled & Posted',
                      detail: 'Publishes automatically at the next exact IST time slot',
                      status: 'auto',
                    },
              ]}
            />

            <InteractiveRuleBuilder
              title="Reels Manual Checklist (Shown to Creators Before Submitting)"
              items={reelChecklist}
              idPrefix={`${brand.slug}-reel`}
              presets={[
                { label: 'Hook text readable in first 1.5s', severity: 'hard' },
                { label: 'Captions kept inside 9:16 safe zone', severity: 'soft' },
              ]}
              onChange={setReelChecklist}
            />
          </div>

          {/* Posts & Stories & Articles */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Feed & Carousel Posts</h2>
                  <p className="text-xs text-slate-500">Enforces hashtag limits automatically on every draft.</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  Max Hashtags
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={maxHashtags}
                    onChange={(e) => setMaxHashtags(Number(e.target.value))}
                    className="w-20 rounded-xl border border-stone-300 px-2.5 py-1.5 text-sm font-bold"
                  />
                </label>
              </div>
              <InteractiveRuleBuilder
                title="Post & Carousel Checklist"
                items={postChecklist}
                idPrefix={`${brand.slug}-post`}
                presets={[
                  { label: 'Brand logo stamped once cleanly', severity: 'hard' },
                  { label: 'First caption line fits above 125-char fold', severity: 'soft' },
                ]}
                onChange={setPostChecklist}
              />
            </div>

            <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Stories (9:16)</h2>
                <p className="text-xs text-slate-500">Prevent profile icons and reply bars from covering text.</p>
              </div>
              <label className="block text-xs font-bold text-slate-700">
                Safe Zone Guidance Note
                <input
                  value={storySafeZone}
                  onChange={(e) => setStorySafeZone(e.target.value)}
                  placeholder="Keep key text away from top 250px & bottom 300px"
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
                />
              </label>
              <InteractiveRuleBuilder
                title="Story Checklist"
                items={storyChecklist}
                idPrefix={`${brand.slug}-story`}
                presets={[
                  { label: 'Leave room for interactive Poll/Link sticker', severity: 'soft' },
                ]}
                onChange={setStoryChecklist}
              />
            </div>
          </div>

          {/* Articles */}
          <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Long-Form Articles</h2>
              <p className="text-xs text-slate-500">Quality thresholds checked inside Articles Studio.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                Minimum Words (Hard Check)
                <input
                  type="number"
                  min={0}
                  value={artMinWords}
                  onChange={(e) => setArtMinWords(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Maximum Words (0 = unlimited)
                <input
                  type="number"
                  min={0}
                  value={artMaxWords}
                  onChange={(e) => setArtMaxWords(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
                />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <InteractiveToggleCard
                title="Require Cited Research Sources"
                description="Ensures factual guides include verified references before publishing."
                checked={artRequireSources}
                onChange={setArtRequireSources}
                onSummary="Warns/requires source links in article metadata."
                offSummary="Allows opinion or lookbook articles without citations."
              />
              <InteractiveToggleCard
                title="Require Canonical Website URL"
                description="Protects SEO when syndicating articles to Medium, Hashnode, or Substack."
                checked={artRequireCanonical}
                onChange={setArtRequireCanonical}
                onSummary="Always prefers publishing to brand site first for canonical SEO."
                offSummary="Allows direct external syndication without a canonical URL."
              />
            </div>
            <InteractiveRuleBuilder
              title="Article Review Checklist"
              items={artChecklist}
              idPrefix={`${brand.slug}-art`}
              onChange={setArtChecklist}
            />
          </div>
        </div>
      )}

      {/* SECTION 3: SCHEDULE & CLOSED DAYS */}
      {activeSection === 'schedule' && (
        <div className="studio-animate-in space-y-6 rounded-3xl border border-stone-200 bg-white p-6 lg:p-8">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Weekly Posting Cadence & Guardrails (IST)</h2>
            <p className="text-sm text-slate-500">
              Click days below to mark them Open or Closed, and see how your daily slots behave in real time.
            </p>
          </div>

          {/* Interactive 7-Day Week Bar */}
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Interactive Weekly Calendar (Click a day to toggle Open / Closed)
            </p>
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
              {DAYS_OF_WEEK.map((d) => {
                const isClosed = closedDays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleClosedDay(d)}
                    className={`rounded-2xl border p-3.5 text-left transition-all ${
                      isClosed
                        ? 'border-rose-300 bg-rose-50 text-rose-900'
                        : 'border-emerald-200 bg-emerald-50/50 text-slate-900 hover:border-emerald-400'
                    }`}
                  >
                    <p className="text-xs font-extrabold">{DAY_SHORT[d]}</p>
                    <span
                      className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                        isClosed ? 'bg-rose-200 text-rose-900' : 'bg-emerald-200 text-emerald-900'
                      }`}
                    >
                      {isClosed ? 'Closed (Blocked)' : `${maxPostsPerDay} slots max`}
                    </span>
                    {!isClosed && exactTimesList.length > 0 && (
                      <p className="mt-1.5 text-[11px] font-semibold text-slate-600">{exactTimesList.join(' · ')}</p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 pt-2">
            <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
              Preferred Exact Posting Times (IST, comma-separated)
              <input
                value={exactTimesText}
                onChange={(e) => setExactTimesText(e.target.value)}
                placeholder="11:30, 19:00"
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
              />
              <span className="mt-1 block text-[11px] font-normal text-slate-500">
                Creators see these as recommended slot pills when scheduling.
              </span>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Max Posts Per Day
              <input
                type="number"
                min={1}
                max={10}
                value={maxPostsPerDay}
                onChange={(e) => setMaxPostsPerDay(Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Minimum Gap (hours)
              <input
                type="number"
                min={0}
                max={168}
                value={minGapHours}
                onChange={(e) => setMinGapHours(Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
              <span className="mt-1 block text-[11px] font-normal text-slate-500">
                Prevents posting too close together.
              </span>
            </label>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-bold text-amber-950">Festival / Admission Peak Buffer</p>
              <p className="text-xs text-amber-900">
                When a post is marked as a Festival Slot, it may add up to <strong>+{festivalExtraSlots}</strong> extra post(s) above the daily cap of {maxPostsPerDay}.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-amber-950">
              Extra Slots
              <input
                type="number"
                min={0}
                max={10}
                value={festivalExtraSlots}
                onChange={(e) => setFestivalExtraSlots(Number(e.target.value))}
                className="w-20 rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm font-bold"
              />
            </label>
          </div>
        </div>
      )}

      {/* SECTION 4: PER-PLATFORM RULES */}
      {activeSection === 'platforms' && (
        <div className="studio-animate-in space-y-5">
          <div className="grid gap-5 md:grid-cols-2">
            {SOCIAL_PLATFORMS.map((p) => {
              const pr = platformRules[p] ?? { enabled: true, exactTimes: [], autoChecks: [], manualChecklist: [] };
              const enabled = pr.enabled !== false;
              const platformLabel = p === 'google_business' ? 'Google Business Profile' : p;
              return (
                <div
                  key={p}
                  className={`rounded-3xl border p-6 space-y-4 transition ${
                    enabled ? 'border-stone-200 bg-white' : 'border-stone-200 bg-stone-50/60 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-extrabold capitalize text-slate-900">{platformLabel}</h3>
                      <p className="text-xs text-slate-500">
                        {enabled ? 'Active for proposals in Composer' : 'Blocked — hidden/disabled in Composer'}
                      </p>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-3.5 py-1.5 text-xs font-bold text-slate-800">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => updatePlatform(p, { enabled: e.target.checked })}
                        className="h-4 w-4 accent-teal-700"
                      />
                      {enabled ? 'Enabled' : 'Disabled'}
                    </label>
                  </div>

                  {enabled && (
                    <>
                      <label className="block text-xs font-bold text-slate-700">
                        Channel-Specific Exact Times (optional override)
                        <input
                          placeholder="e.g. 12:30, 20:00 (leave blank to use brand default)"
                          value={(pr.exactTimes ?? []).join(', ')}
                          onChange={(e) => updatePlatform(p, { exactTimes: csv(e.target.value) })}
                          className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-normal"
                        />
                      </label>

                      <InteractiveRuleBuilder
                        title={`${platformLabel} Extra Checklist`}
                        items={pr.manualChecklist ?? []}
                        idPrefix={`${brand.slug}-${p}`}
                        onChange={(next) => updatePlatform(p, { manualChecklist: next })}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 5: SAFETY GUARDRAILS & CMS */}
      {activeSection === 'safety' && (
        <div className="studio-animate-in space-y-6 rounded-3xl border border-stone-200 bg-white p-6 lg:p-8">
          <InteractiveToggleCard
            title="Strict Real-Photo-Only Guardrail"
            description="Automatically blocks any post flagged as using AI-generated product/garment photos."
            checked={!allowAiProductImages}
            onChange={(strictRealOnly) => setAllowAiProductImages(!strictRealOnly)}
            onSummary="Blocks AI-generated product photos (Hard Error). Best for Sarees, Apparel & Jewellery."
            offSummary="Allows AI-generated graphics & scenes. Best for Courses, Tech & Educational Graphics."
          />

          <label className="block text-xs font-bold text-slate-700">
            Banned Phrases (Auto-Blocked in Captions — comma-separated)
            <input
              value={bannedText}
              onChange={(e) => setBannedText(e.target.value)}
              placeholder="e.g. FREE, ₹0, LinkedIn Verified"
              className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
            />
            <span className="mt-1 block text-[11px] font-normal text-slate-500">
              Any caption containing these exact words will be stopped before Manager review.
            </span>
          </label>

          <InteractiveOptionCards
            label="Website Publishing Connector (CMS Type)"
            helperText="Select where approved articles from Articles Studio should publish."
            value={cmsType}
            onChange={setCmsType}
            options={CMS_TYPE_CARDS}
            columns={3}
          />
        </div>
      )}
    </form>
  );
}
