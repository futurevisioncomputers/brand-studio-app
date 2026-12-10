import { useState } from 'react';
import type { BrandCreativeProfile, WebsiteCmsType } from '@brand-studio/shared';
import {
  ArrowRight,
  Building2,
  Camera,
  Code2,
  Film,
  Globe,
  Layers,
  Palette,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';
import { Field } from './ui/StudioControls';
import {
  InteractiveOptionCards,
  InteractiveToggleCard,
  type OptionCardSpec,
} from './interactive/StudioOptionCards';

const INTEREST_OPTIONS: OptionCardSpec<BrandCreativeProfile['interestSkill']>[] = [
  {
    value: 'interest-fashion-ethnic',
    title: 'Fashion & Ethnic',
    shortDesc: 'Visual lookbooks, fabric close-ups, festive drops & WhatsApp enquiry CTAs.',
    whenToChoose: 'Best for sarees, boutique apparel, jewellery, and seasonal collections.',
    outcomeBadge: 'Lookbook & Reel Focus',
    outcomeTone: 'indigo',
    avoidNote: 'Software, coaching, or technical courses.',
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    value: 'interest-edtech-career',
    title: 'EdTech & Career',
    shortDesc: 'Batch launches, skill roadmaps, student outcomes & admission lead hooks.',
    whenToChoose: 'Best for training institutes, bootcamps, and career portals.',
    outcomeBadge: 'Admissions & Guides',
    outcomeTone: 'teal',
    avoidNote: 'Physical product catalogs or retail fashion.',
    icon: <Layers className="h-4 w-4" />,
  },
  {
    value: 'interest-local-retail-d2c',
    title: 'Local Retail & D2C',
    shortDesc: 'In-store offers, local Google Maps visibility & fast festival promos.',
    whenToChoose: 'Best for city shops, showrooms, and direct-to-consumer brands.',
    outcomeBadge: 'Local & Offer Driven',
    outcomeTone: 'amber',
    avoidNote: 'Pure enterprise B2B software.',
    icon: <Store className="h-4 w-4" />,
  },
  {
    value: 'interest-b2b-tech-services',
    title: 'B2B & Tech Services',
    shortDesc: 'LinkedIn thought leadership, case studies & authority articles.',
    whenToChoose: 'Best for agencies, SaaS tools, and consulting teams.',
    outcomeBadge: 'Authority & LinkedIn',
    outcomeTone: 'slate',
    avoidNote: 'Consumer impulse shopping or ethnic wear.',
    icon: <Building2 className="h-4 w-4" />,
  },
];

const DESIGN_TOOL_OPTIONS: OptionCardSpec<BrandCreativeProfile['designTool']>[] = [
  {
    value: 'canva',
    title: 'Canva Templates',
    shortDesc: 'Fresh template-driven banners, carousels & educational cards.',
    whenToChoose: 'Pick when your team edits designs from Canva gallery templates.',
    outcomeBadge: 'Graphic & Carousel',
    outcomeTone: 'teal',
    icon: <Palette className="h-4 w-4" />,
  },
  {
    value: 'product_frame',
    title: 'Product Frame Lookbook',
    shortDesc: 'Clean framing around authentic photos of real products or garments.',
    whenToChoose: 'Pick for boutiques & retail brands where real photography builds trust.',
    outcomeBadge: 'Real Photo First',
    outcomeTone: 'emerald',
    icon: <Camera className="h-4 w-4" />,
  },
  {
    value: 'figma',
    title: 'Figma Component Sync',
    shortDesc: 'Structured product UI frames, diagrams & design-system assets.',
    whenToChoose: 'Pick for software or digital products managed in Figma.',
    outcomeBadge: 'Design System',
    outcomeTone: 'indigo',
    icon: <Layers className="h-4 w-4" />,
  },
  {
    value: 'video_studio',
    title: 'Video / Reel Studio',
    shortDesc: 'Vertical 9:16 video-first brand focused on Reels & YouTube Shorts.',
    whenToChoose: 'Pick when most weekly posts are short videos rather than static cards.',
    outcomeBadge: '9:16 Video First',
    outcomeTone: 'amber',
    icon: <Film className="h-4 w-4" />,
  },
];

const CMS_OPTIONS: OptionCardSpec<WebsiteCmsType>[] = [
  {
    value: 'none',
    title: 'No Website Yet',
    shortDesc: 'Hold articles inside Brand Studio or share externally via backlinks.',
    whenToChoose: 'Pick if the brand only sells on Instagram / WhatsApp right now.',
    outcomeBadge: 'Social + Link-in-Bio',
    outcomeTone: 'slate',
    icon: <Store className="h-4 w-4" />,
  },
  {
    value: 'shopify_blog',
    title: 'Shopify Store & Blog',
    shortDesc: 'Syncs new Shopify product drops and publishes SEO blog articles.',
    whenToChoose: 'Pick when the brand storefront runs on Shopify.',
    outcomeBadge: 'Auto Product + Blog',
    outcomeTone: 'emerald',
    icon: <ShoppingBag className="h-4 w-4" />,
  },
  {
    value: 'github_pages',
    title: 'GitHub Pages Static Site',
    shortDesc: 'Commits approved markdown articles directly into your website repo.',
    whenToChoose: 'Pick for static sites hosted via GitHub Pages (like Future Vision).',
    outcomeBadge: 'Direct Git Commit',
    outcomeTone: 'teal',
    icon: <Code2 className="h-4 w-4" />,
  },
  {
    value: 'wordpress_rest',
    title: 'WordPress / NERDIT CMS',
    shortDesc: 'Sends approved articles to an external REST or blog endpoint.',
    whenToChoose: 'Pick for WordPress or custom blog APIs.',
    outcomeBadge: 'API Draft / Publish',
    outcomeTone: 'indigo',
    icon: <Globe className="h-4 w-4" />,
  },
];

type WizardStep = 'identity' | 'creative' | 'website';

export default function AddBrandModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addBrand, showHelpIcons } = useStudio();
  const [step, setStep] = useState<WizardStep>('identity');
  const [name, setName] = useState('');
  const [industryLabel, setIndustryLabel] = useState('Fashion & Retail');
  const [website, setWebsite] = useState('');
  const [handle, setHandle] = useState('');
  const [cta, setCta] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1E293B');
  const [accentColor, setAccentColor] = useState('#0D9488');
  const [designTool, setDesignTool] = useState<BrandCreativeProfile['designTool']>('product_frame');
  const [interestSkill, setInterestSkill] = useState<BrandCreativeProfile['interestSkill']>('interest-fashion-ethnic');
  const [cmsType, setCmsType] = useState<WebsiteCmsType>('none');
  const [allowAiProductImages, setAllowAiProductImages] = useState(false);

  if (!open) return null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setStep('identity');
      return;
    }
    addBrand({
      name,
      industryLabel,
      website,
      handle,
      cta,
      primaryColor,
      accentColor,
      designTool,
      interestSkill,
      allowAiProductImages,
      cmsType,
    });
    setName('');
    setWebsite('');
    setHandle('');
    setCta('');
    setStep('identity');
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-label="Onboard New Brand"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl"
      >
        {/* Header + Live Brand Preview */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 bg-stone-50/80 px-6 py-5">
          <div className="flex items-center gap-3.5">
            <span
              className="flex h-12 w-12 items-center justify-center rounded-2xl text-base font-black text-white shadow-sm"
              style={{ backgroundColor: primaryColor }}
            >
              {(name.trim() || 'NB').slice(0, 2).toUpperCase()}
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                {name.trim() ? `Onboard ${name.trim()}` : 'Onboard New Brand'}
              </h2>
              <p className="text-xs text-slate-500">
                Each step explains what every option does so you can configure the brand confidently.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-stone-200/70 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Interactive Step Tabs */}
        <div className="grid grid-cols-3 border-b border-stone-200 bg-white px-6 pt-3 text-xs">
          {[
            { id: 'identity' as const, label: '1. Brand Identity & Colors' },
            { id: 'creative' as const, label: '2. Content Style & Design' },
            { id: 'website' as const, label: '3. Website & Photo Rules' },
          ].map((tab) => {
            const active = step === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStep(tab.id)}
                className={`border-b-2 pb-3 text-center font-bold transition ${
                  active ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={submit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {step === 'identity' && (
              <div className="studio-animate-in space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Brand Name *" helpId="brandModal.name" showHelpIcons={showHelpIcons}>
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={HELP_TEXT['brandModal.name'].placeholder}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-slate-900"
                    />
                  </Field>
                  <Field label="Industry Label" helpId="brandModal.industry" showHelpIcons={showHelpIcons}>
                    <input
                      value={industryLabel}
                      onChange={(e) => setIndustryLabel(e.target.value)}
                      placeholder={HELP_TEXT['brandModal.industry'].placeholder}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-slate-900"
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Official Social Handle (optional)" helpId="brandModal.handle" showHelpIcons={showHelpIcons}>
                    <input
                      value={handle}
                      onChange={(e) => setHandle(e.target.value)}
                      placeholder={HELP_TEXT['brandModal.handle'].placeholder}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-slate-900"
                    />
                  </Field>
                  <Field label="Default Call-to-Action (optional)" helpId="brandModal.defaultCta" showHelpIcons={showHelpIcons}>
                    <input
                      value={cta}
                      onChange={(e) => setCta(e.target.value)}
                      placeholder={HELP_TEXT['brandModal.defaultCta'].placeholder}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-slate-900"
                    />
                  </Field>
                </div>

                <div className="grid gap-4 rounded-2xl border border-stone-200 bg-stone-50/70 p-4 sm:grid-cols-2">
                  <Field label="Primary Brand Color" helpId="brandModal.primaryColor" showHelpIcons={showHelpIcons}>
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="h-11 w-16 cursor-pointer rounded-xl border border-stone-300 bg-white p-1"
                      />
                      <span className="font-mono text-xs font-bold text-slate-600">{primaryColor}</span>
                    </div>
                  </Field>
                  <Field label="Accent Highlight Color" helpId="brandModal.accentColor" showHelpIcons={showHelpIcons}>
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        className="h-11 w-16 cursor-pointer rounded-xl border border-stone-300 bg-white p-1"
                      />
                      <span className="font-mono text-xs font-bold text-slate-600">{accentColor}</span>
                    </div>
                  </Field>
                </div>
              </div>
            )}

            {step === 'creative' && (
              <div className="studio-animate-in space-y-6">
                <InteractiveOptionCards
                  label="1. Industry Content Playbook (Interest Skill)"
                  helpId="brand.interestSkill"
                  showHelpIcons={showHelpIcons}
                  helperText="Hover or select an option to see how it shapes post hooks, hashtags, and AI drafting tone."
                  value={interestSkill}
                  onChange={setInterestSkill}
                  options={INTEREST_OPTIONS}
                  columns={2}
                />

                <InteractiveOptionCards
                  label="2. Primary Design Workflow (Design Tool)"
                  helpId="brand.designTool"
                  showHelpIcons={showHelpIcons}
                  helperText="Tells designers and AI tools how visuals are normally produced for this brand."
                  value={designTool}
                  onChange={setDesignTool}
                  options={DESIGN_TOOL_OPTIONS}
                  columns={2}
                />
              </div>
            )}

            {step === 'website' && (
              <div className="studio-animate-in space-y-6">
                <InteractiveOptionCards
                  label="Website & Article Publishing Connector"
                  helpId="settings.cms"
                  showHelpIcons={showHelpIcons}
                  helperText="Choose where approved long-form articles should go. You can connect API keys later in Articles Studio."
                  value={cmsType}
                  onChange={setCmsType}
                  options={CMS_OPTIONS}
                  columns={2}
                />

                <Field
                  label="Website URL (optional — leave blank if this brand only uses Link-in-Bio)"
                  helpId="brandModal.website"
                  showHelpIcons={showHelpIcons}
                >
                  <input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder={HELP_TEXT['brandModal.website'].placeholder}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-slate-900"
                  />
                </Field>

                <InteractiveToggleCard
                  title="Strict Real-Photo-Only Guardrail"
                  helpId="brand.allowAiProductImages"
                  showHelpIcons={showHelpIcons}
                  description="Prevents creators from submitting AI-generated product/garment photos that might mislead buyers."
                  checked={!allowAiProductImages}
                  onChange={(enforceRealOnly) => setAllowAiProductImages(!enforceRealOnly)}
                  onSummary="Blocks posts marked as AI-generated product images. Recommended for Sarees, Fashion, and Jewellery."
                  offSummary="Allows AI-generated illustrations & graphics alongside photos. Recommended for EdTech or SaaS."
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-6 py-4">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              <span>Starts with safe Human Approval mode & editable Rulebook v1.</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-stone-100"
              >
                Cancel
              </button>
              {step !== 'website' && (
                <button
                  type="button"
                  onClick={() => setStep(step === 'identity' ? 'creative' : 'website')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-700 bg-teal-50 px-4 py-2.5 text-xs font-bold text-teal-900 hover:bg-teal-100"
                >
                  Next: {step === 'identity' ? 'Style & Design' : 'Website & Safety'} <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 shadow-xs"
              >
                Create Brand
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
