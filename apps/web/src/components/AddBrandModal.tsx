import { useState } from 'react';
import type { BrandCreativeProfile, WebsiteCmsType } from '@brand-studio/shared';
import { X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function AddBrandModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addBrand } = useStudio();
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
    if (!name.trim()) return;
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
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900">Onboard New Brand</h2>
          <button type="button" aria-label="Close modal" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 grid gap-3 text-xs">
          <label className="font-bold text-slate-700">
            Brand Name *
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Vastra Heritage"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-slate-900"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="font-bold text-slate-700">
              Industry
              <input
                value={industryLabel}
                onChange={(e) => setIndustryLabel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="font-bold text-slate-700">
              Interest Skill
              <select
                value={interestSkill}
                onChange={(e) => setInterestSkill(e.target.value as BrandCreativeProfile['interestSkill'])}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="interest-fashion-ethnic">Fashion & Ethnic</option>
                <option value="interest-edtech-career">EdTech & Career</option>
                <option value="interest-local-retail-d2c">Local Retail & D2C</option>
                <option value="interest-b2b-tech-services">B2B & Tech Services</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="font-bold text-slate-700">
              Official Handle / Account (optional)
              <input
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="Real social handle"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="font-bold text-slate-700">
              Website CMS
              <select
                value={cmsType}
                onChange={(e) => setCmsType(e.target.value as WebsiteCmsType)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="none">No Website</option>
                <option value="shopify_blog">Shopify</option>
                <option value="github_pages">GitHub Pages</option>
                <option value="wordpress_rest">WordPress</option>
                <option value="nerdit_firestore">NERDIT CMS</option>
              </select>
            </label>
          </div>

          <label className="font-bold text-slate-700">
            Website URL (optional)
            <input
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="Leave blank if no website"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-slate-900"
            />
          </label>

          <div className="grid grid-cols-3 gap-3">
            <label className="font-bold text-slate-700">
              Design Tool
              <select
                value={designTool}
                onChange={(e) => setDesignTool(e.target.value as BrandCreativeProfile['designTool'])}
                className="mt-1 w-full rounded-xl border border-stone-300 px-2 py-2 text-sm text-slate-900"
              >
                <option value="canva">Canva Templates</option>
                <option value="product_frame">Product Frame</option>
                <option value="figma">Figma Sync</option>
                <option value="video_studio">Video Studio</option>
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

          <label className="flex items-center gap-2 font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={!allowAiProductImages}
              onChange={(e) => setAllowAiProductImages(!e.target.checked)}
            />
            Enforce real product photos only (block AI-generated garment/product photos)
          </label>

          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-stone-300 px-4 py-2 font-bold text-slate-700">
              Cancel
            </button>
            <button type="submit" className="rounded-xl bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800">
              Create Brand
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
