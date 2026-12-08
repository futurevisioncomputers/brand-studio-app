import { useEffect, useState } from 'react';
import type { BrandCreativeProfile, BrandRulebook, WebsiteCmsType } from '@brand-studio/shared';
import { Save } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function BrandSettingsPage() {
  const { visibleBrands, activeBrand, updateBrand } = useStudio();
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

  // Rulebook fields
  const [maxHashtags, setMaxHashtags] = useState(12);
  const [postNotes, setPostNotes] = useState('');
  const [reelAudioMode, setReelAudioMode] = useState<BrandRulebook['reels']['audioMode']>('manual_instagram_music');
  const [reelMaxSec, setReelMaxSec] = useState(45);
  const [reelNotes, setReelNotes] = useState('');
  const [storySafeZone, setStorySafeZone] = useState('');
  const [storyNotes, setStoryNotes] = useState('');
  const [preferredDays, setPreferredDays] = useState('');
  const [preferredWindows, setPreferredWindows] = useState('');
  const [minGapHours, setMinGapHours] = useState(12);
  const [savedNotice, setSavedNotice] = useState(false);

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

    const rb = brand.creative.rulebook;
    setMaxHashtags(rb.posts.maxHashtags);
    setPostNotes(rb.posts.notes.join('\n'));
    setReelAudioMode(rb.reels.audioMode);
    setReelMaxSec(rb.reels.maxSeconds);
    setReelNotes(rb.reels.notes.join('\n'));
    setStorySafeZone(rb.stories.safeZoneNote);
    setStoryNotes(rb.stories.notes.join('\n'));
    setPreferredDays(rb.schedule.preferredDays.join(', '));
    setPreferredWindows(rb.schedule.preferredWindows.join(', '));
    setMinGapHours(rb.schedule.minGapHours);
    setSavedNotice(false);
  }, [brand]);

  if (!brand) return null;

  const lines = (text: string) => text.split('\n').map((s) => s.trim()).filter(Boolean);
  const csv = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean);

  function save(e: React.FormEvent) {
    e.preventDefault();
    updateBrand(brand.id, {
      website: website.trim(),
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
          posts: {
            ...brand.creative.rulebook.posts,
            maxHashtags: Number(maxHashtags) || 10,
            notes: lines(postNotes),
          },
          reels: {
            ...brand.creative.rulebook.reels,
            audioMode: reelAudioMode,
            maxSeconds: Number(reelMaxSec) || 45,
            notes: lines(reelNotes),
          },
          stories: {
            ...brand.creative.rulebook.stories,
            safeZoneNote: storySafeZone.trim(),
            notes: lines(storyNotes),
          },
          schedule: {
            ...brand.creative.rulebook.schedule,
            preferredDays: csv(preferredDays),
            preferredWindows: csv(preferredWindows),
            minGapHours: Number(minGapHours) || 12,
          },
        },
      },
      websiteCms: {
        ...brand.websiteCms,
        type: cmsType,
        endpointUrl: cmsUrl.trim() || undefined,
      },
    });
    setSavedNotice(true);
  }

  return (
    <form onSubmit={save} className="max-w-4xl space-y-6 rounded-2xl border border-stone-200 bg-white p-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Creative Profile & Rulebook — {brand.name}</h1>
        <p className="text-xs text-slate-500">
          Configure tools, colors, website CMS, and per-format rules for Posts, Reels, Stories, and Schedule Times.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 text-xs">
        <label className="font-bold text-slate-700">
          Design Tool Adapter
          <select
            value={designTool}
            onChange={(e) => setDesignTool(e.target.value as BrandCreativeProfile['designTool'])}
            className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="canva">Canva Fresh Templates</option>
            <option value="product_frame">Product Frame Lookbook (Real Photos)</option>
            <option value="figma">Figma Component Sync</option>
            <option value="video_studio">Video / Reel Studio</option>
          </select>
        </label>

        <label className="font-bold text-slate-700">
          Color Strategy
          <select
            value={colorMode}
            onChange={(e) => setColorMode(e.target.value as BrandCreativeProfile['colorMode'])}
            className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="rotating_looks">Rotating Multi-Look Palettes</option>
            <option value="fixed_palette">Fixed Brand Palette</option>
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

        <label className="font-bold text-slate-700">
          Website URL (leave empty if brand has no website)
          <input value={website} onChange={(e) => setWebsite(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal" />
        </label>

        <label className="font-bold text-slate-700">
          Website CMS Type
          <select
            value={cmsType}
            onChange={(e) => setCmsType(e.target.value as WebsiteCmsType)}
            className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="none">No Website</option>
            <option value="github_pages">GitHub Pages (Static Site)</option>
            <option value="shopify_blog">Shopify Blog</option>
            <option value="nerdit_firestore">NERDIT Blog CMS</option>
            <option value="wordpress_rest">WordPress REST API</option>
            <option value="custom_webhook">Custom Webhook</option>
          </select>
        </label>
      </div>

      <div className="grid gap-4 border-t border-stone-200 pt-5 sm:grid-cols-2 text-xs">
        <div className="space-y-3 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Posts & Carousel Rules</h2>
          <label className="block font-bold text-slate-700">
            Max Hashtags
            <input type="number" min={0} max={30} value={maxHashtags} onChange={(e) => setMaxHashtags(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
          </label>
          <label className="block font-bold text-slate-700">
            Rules (one per line)
            <textarea rows={3} value={postNotes} onChange={(e) => setPostNotes(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2.5 font-normal" />
          </label>
        </div>

        <div className="space-y-3 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Reels Rules & Audio Mode</h2>
          <div className="grid grid-cols-2 gap-2">
            <label className="font-bold text-slate-700">
              Audio Routing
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
            Reel Rules (one per line)
            <textarea rows={3} value={reelNotes} onChange={(e) => setReelNotes(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2.5 font-normal" />
          </label>
        </div>

        <div className="space-y-3 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Stories Rules</h2>
          <label className="block font-bold text-slate-700">
            Safe Zone Rule
            <input value={storySafeZone} onChange={(e) => setStorySafeZone(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal" />
          </label>
          <label className="block font-bold text-slate-700">
            Story Rules (one per line)
            <textarea rows={2} value={storyNotes} onChange={(e) => setStoryNotes(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2.5 font-normal" />
          </label>
        </div>

        <div className="space-y-3 rounded-xl bg-stone-50 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Posting Schedule Rules</h2>
          <label className="block font-bold text-slate-700">
            Preferred Days (comma-separated)
            <input value={preferredDays} onChange={(e) => setPreferredDays(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="font-bold text-slate-700">
              Time Windows (IST)
              <input value={preferredWindows} onChange={(e) => setPreferredWindows(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal" />
            </label>
            <label className="font-bold text-slate-700">
              Min Gap (hours)
              <input type="number" min={1} max={168} value={minGapHours} onChange={(e) => setMinGapHours(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2" />
            </label>
          </div>
        </div>
      </div>

      <label className="block text-xs font-bold text-slate-700">
        Banned Phrases (comma-separated)
        <input value={bannedText} onChange={(e) => setBannedText(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal" />
      </label>

      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input type="checkbox" checked={!allowAiProductImages} onChange={(e) => setAllowAiProductImages(!e.target.checked)} />
        Strict Real-Photo-Only Guardrail (block AI-generated product photos)
      </label>

      <div className="flex items-center gap-3">
        <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800">
          <Save className="h-4 w-4" /> Save Brand Rulebook
        </button>
        {savedNotice && <span className="text-xs font-bold text-emerald-700">Saved locally!</span>}
      </div>
    </form>
  );
}
