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
import { Save } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

function formatChecklist(items: readonly ChecklistItem[]): string {
  return items.map((r) => `[${r.severity.toUpperCase()}] ${r.text}`).join('\n');
}

function parseChecklist(text: string, prefix: string): ChecklistItem[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, idx) => {
      const m = /^\[(HARD|SOFT)\]\s*(.+)$/i.exec(line);
      if (m) {
        return {
          id: `${prefix}-${idx + 1}`,
          severity: m[1].toLowerCase() === 'hard' ? 'hard' : 'soft',
          text: m[2].trim(),
        };
      }
      return { id: `${prefix}-${idx + 1}`, severity: 'soft', text: line };
    });
}

export default function BrandSettingsPage() {
  const { visibleBrands, activeBrand, currentUser, updateBrand } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];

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
  const [postManualText, setPostManualText] = useState('');
  const [reelAudioMode, setReelAudioMode] = useState<BrandRulebook['reels']['audioMode']>('manual_instagram_music');
  const [reelMaxSec, setReelMaxSec] = useState(45);
  const [reelManualText, setReelManualText] = useState('');
  const [storySafeZone, setStorySafeZone] = useState('');
  const [storyManualText, setStoryManualText] = useState('');
  const [artMinWords, setArtMinWords] = useState(500);
  const [artMaxWords, setArtMaxWords] = useState(2000);
  const [artRequireSources, setArtRequireSources] = useState(true);
  const [artRequireCanonical, setArtRequireCanonical] = useState(true);
  const [artManualText, setArtManualText] = useState('');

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
    setPostManualText(formatChecklist(rb.posts.manualChecklist));
    setReelAudioMode(rb.reels.audioMode);
    setReelMaxSec(rb.reels.maxSeconds);
    setReelManualText(formatChecklist(rb.reels.manualChecklist));
    setStorySafeZone(rb.stories.safeZoneNote);
    setStoryManualText(formatChecklist(rb.stories.manualChecklist));
    setArtMinWords(rb.articles.minWords);
    setArtMaxWords(rb.articles.maxWords);
    setArtRequireSources(rb.articles.requireSources);
    setArtRequireCanonical(rb.articles.requireCanonical);
    setArtManualText(formatChecklist(rb.articles.manualChecklist));

    setExactTimesText(rb.schedule.exactTimes.join(', '));
    setMaxPostsPerDay(rb.schedule.maxPostsPerDay);
    setFestivalExtraSlots(rb.schedule.festivalExtraSlots);
    setClosedDays(rb.schedule.closedDays);
    setMinGapHours(rb.schedule.minGapHours);
    setPlatformRules(rb.platforms ?? {});
    setSavedVersion(null);
  }, [brand]);

  if (!brand) return null;

  const csv = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean);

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
            manualChecklist: parseChecklist(postManualText, `${brand.slug}-post-v${nextVersion}`),
          },
          reels: {
            ...brand.creative.rulebook.reels,
            audioMode: reelAudioMode,
            maxSeconds: Number(reelMaxSec) || 45,
            manualChecklist: parseChecklist(reelManualText, `${brand.slug}-reel-v${nextVersion}`),
          },
          stories: {
            ...brand.creative.rulebook.stories,
            safeZoneNote: storySafeZone.trim(),
            manualChecklist: parseChecklist(storyManualText, `${brand.slug}-story-v${nextVersion}`),
          },
          articles: {
            ...brand.creative.rulebook.articles,
            minWords: Number(artMinWords) || 0,
            maxWords: Number(artMaxWords) || 0,
            requireSources: artRequireSources,
            requireCanonical: artRequireCanonical,
            manualChecklist: parseChecklist(artManualText, `${brand.slug}-art-v${nextVersion}`),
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
  }

  return (
    <form onSubmit={save} className="max-w-5xl space-y-6 rounded-2xl border border-stone-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Creative Profile & Full Rulebook — {brand.name}</h1>
          <p className="text-xs text-slate-500">
            Split into <strong>Automatic Checks</strong> (enforced by code) and <strong>Manual Checklist Items</strong> (<code>[HARD]</code> / <code>[SOFT]</code>).
          </p>
        </div>
        <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-extrabold text-white">
          Rulebook v{brand.creative.rulebook.version}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
        <label className="font-bold text-slate-700">
          Real Handle / Account
          <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="Enter verified handle" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal" />
        </label>
        <label className="font-bold text-slate-700">
          Website URL (empty = no website)
          <input value={website} onChange={(e) => setWebsite(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal" />
        </label>
        <label className="font-bold text-slate-700">
          Website CMS Type
          <select value={cmsType} onChange={(e) => setCmsType(e.target.value as WebsiteCmsType)} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm">
            <option value="none">No Website</option>
            <option value="github_pages">GitHub Pages</option>
            <option value="shopify_blog">Shopify</option>
            <option value="nerdit_firestore">NERDIT Blog CMS</option>
            <option value="wordpress_rest">WordPress REST API</option>
            <option value="custom_webhook">Custom Webhook</option>
          </select>
        </label>

        <label className="font-bold text-slate-700">
          Design Tool Adapter
          <select value={designTool} onChange={(e) => setDesignTool(e.target.value as BrandCreativeProfile['designTool'])} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm">
            <option value="canva">Canva Fresh Templates</option>
            <option value="product_frame">Product Frame Lookbook (Real Photos)</option>
            <option value="figma">Figma Component Sync</option>
            <option value="video_studio">Video / Reel Studio</option>
          </select>
        </label>
        <label className="font-bold text-slate-700">
          Primary Color
          <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-stone-300 p-1" />
        </label>
        <label className="font-bold text-slate-700">
          Accent Color
          <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-stone-300 p-1" />
        </label>
      </div>

      {/* Format & Article Rulebooks */}
      <div className="grid gap-4 border-t border-stone-200 pt-5 sm:grid-cols-2 text-xs">
        <div className="space-y-2.5 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Posts & Carousel</h2>
          <label className="block font-bold text-slate-700">
            Auto Check: Max Hashtags (Hard)
            <input type="number" min={0} max={30} value={maxHashtags} onChange={(e) => setMaxHashtags(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
          </label>
          <label className="block font-bold text-slate-700">
            Manual Checklist ([HARD] / [SOFT] per line)
            <textarea rows={3} value={postManualText} onChange={(e) => setPostManualText(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2.5 font-normal" />
          </label>
        </div>

        <div className="space-y-2.5 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Reels</h2>
          <div className="grid grid-cols-2 gap-2">
            <label className="font-bold text-slate-700">
              Auto Route: Audio Mode
              <select value={reelAudioMode} onChange={(e) => setReelAudioMode(e.target.value as BrandRulebook['reels']['audioMode'])} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-2 py-2">
                <option value="manual_instagram_music">Manual IG Music (Poster Queue)</option>
                <option value="royalty_free_mux">Auto Mux Track</option>
                <option value="voiceover">Voiceover</option>
              </select>
            </label>
            <label className="font-bold text-slate-700">
              Max Seconds
              <input type="number" min={5} max={180} value={reelMaxSec} onChange={(e) => setReelMaxSec(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
            </label>
          </div>
          <label className="block font-bold text-slate-700">
            Manual Checklist ([HARD] / [SOFT] per line)
            <textarea rows={3} value={reelManualText} onChange={(e) => setReelManualText(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2.5 font-normal" />
          </label>
        </div>

        <div className="space-y-2.5 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Stories</h2>
          <label className="block font-bold text-slate-700">
            Safe Zone Rule
            <input value={storySafeZone} onChange={(e) => setStorySafeZone(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal" />
          </label>
          <label className="block font-bold text-slate-700">
            Manual Checklist ([HARD] / [SOFT] per line)
            <textarea rows={3} value={storyManualText} onChange={(e) => setStoryManualText(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2.5 font-normal" />
          </label>
        </div>

        <div className="space-y-2.5 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Articles</h2>
          <div className="grid grid-cols-2 gap-2">
            <label className="font-bold text-slate-700">
              Auto Check: Min Words
              <input type="number" min={0} value={artMinWords} onChange={(e) => setArtMinWords(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
            </label>
            <label className="font-bold text-slate-700">
              Max Words (0 = none)
              <input type="number" min={0} value={artMaxWords} onChange={(e) => setArtMaxWords(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
            </label>
          </div>
          <div className="flex flex-wrap gap-4 font-semibold text-slate-700">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={artRequireSources} onChange={(e) => setArtRequireSources(e.target.checked)} />
              Require sources
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={artRequireCanonical} onChange={(e) => setArtRequireCanonical(e.target.checked)} />
              Require canonical URL
            </label>
          </div>
          <textarea rows={2} value={artManualText} onChange={(e) => setArtManualText(e.target.value)} placeholder="Manual article checklist" className="w-full rounded-xl border border-stone-300 bg-white p-2.5 font-normal" />
        </div>
      </div>

      {/* Automatic Schedule Checks */}
      <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs">
        <h2 className="text-sm font-extrabold text-slate-900">Automatic Schedule Checks (IST)</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="font-bold text-slate-700 sm:col-span-2">
            Exact Posting Times (HH:mm comma-separated)
            <input value={exactTimesText} onChange={(e) => setExactTimesText(e.target.value)} placeholder="11:30, 19:00" className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal" />
          </label>
          <label className="font-bold text-slate-700">
            Max Posts / Day
            <input type="number" min={1} max={10} value={maxPostsPerDay} onChange={(e) => setMaxPostsPerDay(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
          </label>
          <label className="font-bold text-slate-700">
            Festival Extra Slots
            <input type="number" min={0} max={10} value={festivalExtraSlots} onChange={(e) => setFestivalExtraSlots(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="font-bold text-slate-700">Closed Days (hard block on scheduling):</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {DAYS_OF_WEEK.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleClosedDay(d)}
                  className={`rounded-xl border px-3 py-1 font-bold ${
                    closedDays.includes(d)
                      ? 'border-rose-700 bg-rose-700 text-white'
                      : 'border-stone-300 bg-white text-slate-700'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <label className="font-bold text-slate-700">
            Minimum Gap Between Posts (hours, Hard Check)
            <input type="number" min={0} max={168} value={minGapHours} onChange={(e) => setMinGapHours(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
          </label>
        </div>
      </div>

      {/* Per-Platform Rules */}
      <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs">
        <h2 className="text-sm font-extrabold text-slate-900">Per-Platform Rules</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {SOCIAL_PLATFORMS.map((p) => {
            const pr = platformRules[p] ?? { enabled: true, exactTimes: [], autoChecks: [], manualChecklist: [] };
            return (
              <div key={p} className="rounded-xl border border-stone-200 bg-white p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold capitalize text-slate-900">{p}</span>
                  <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={pr.enabled !== false}
                      onChange={(e) => updatePlatform(p, { enabled: e.target.checked })}
                    />
                    Enabled
                  </label>
                </div>
                <input
                  placeholder="Exact times (e.g. 12:30, 20:00)"
                  value={(pr.exactTimes ?? []).join(', ')}
                  onChange={(e) => updatePlatform(p, { exactTimes: csv(e.target.value) })}
                  className="w-full rounded-lg border border-stone-300 px-2.5 py-1.5"
                />
                <textarea
                  rows={2}
                  placeholder={`[HARD] / [SOFT] ${p} manual checklist`}
                  value={formatChecklist(pr.manualChecklist ?? [])}
                  onChange={(e) => updatePlatform(p, { manualChecklist: parseChecklist(e.target.value, `${brand.slug}-${p}`) })}
                  className="w-full rounded-lg border border-stone-300 p-2"
                />
              </div>
            );
          })}
        </div>
      </div>

      <label className="block text-xs font-bold text-slate-700">
        Auto Check: Banned Phrases (comma-separated, Hard)
        <input value={bannedText} onChange={(e) => setBannedText(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal" />
      </label>

      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input type="checkbox" checked={!allowAiProductImages} onChange={(e) => setAllowAiProductImages(!e.target.checked)} />
        Auto Check: Strict Real-Photo-Only Guardrail (Hard)
      </label>

      <div className="flex items-center gap-3">
        <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800">
          <Save className="h-4 w-4" /> Save Rulebook (Bump to v{(brand.creative.rulebook.version ?? 1) + 1})
        </button>
        {savedVersion !== null && <span className="text-xs font-bold text-emerald-700">Saved Rulebook v{savedVersion}!</span>}
      </div>
    </form>
  );
}
