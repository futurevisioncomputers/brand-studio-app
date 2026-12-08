import { useState } from 'react';
import { buildWhatsAppUrl, type SocialPlatform } from '@brand-studio/shared';
import { ExternalLink, MessageCircle, MousePointerClick, Plus } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function LinkInBioPage() {
  const { visibleBrands, activeBrand, trackedLinks, createTrackedLink, recordTrackedClick } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  const [label, setLabel] = useState('');
  const [targetType, setTargetType] = useState<'url' | 'whatsapp'>('whatsapp');
  const [destUrl, setDestUrl] = useState('');
  const [phone, setPhone] = useState('');
  const [prefill, setPrefill] = useState('');
  const [platform, setPlatform] = useState<SocialPlatform>('instagram');

  if (!brand) return null;

  const brandLinks = trackedLinks.filter((l) => l.brandId === brand.id);

  function addLink(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    createTrackedLink({
      brandId: brand.id,
      label,
      targetType,
      destinationUrl: destUrl || brand.website,
      whatsappPhone: phone,
      prefillMessage: prefill,
      platform,
    });
    setLabel('');
    setDestUrl('');
    setPrefill('');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Tracked Links & WhatsApp Buttons — {brand.name}</h1>
          <p className="text-xs text-slate-500">
            Every post link (`/l/code`) records brand, post & platform before redirecting to your website or WhatsApp chat.
          </p>
        </div>

        <form onSubmit={addLink} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 text-xs">
          <h2 className="text-sm font-extrabold text-slate-900">Create Tracked Link / WhatsApp CTA</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              required
              placeholder="Link label (e.g. Bridal Silk Reel)"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-2 sm:col-span-2"
            />
            <select
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as 'url' | 'whatsapp')}
              className="rounded-xl border border-stone-300 px-3 py-2"
            >
              <option value="whatsapp">WhatsApp Click-to-Chat</option>
              <option value="url">Website / UTM URL</option>
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as SocialPlatform)}
              className="rounded-xl border border-stone-300 px-3 py-2"
            >
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
              <option value="linkedin">LinkedIn</option>
              <option value="pinterest">Pinterest</option>
              <option value="youtube">YouTube</option>
            </select>
            {targetType === 'whatsapp' ? (
              <input
                placeholder="WhatsApp number (+91...)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="rounded-xl border border-stone-300 px-3 py-2"
              />
            ) : (
              <input
                placeholder="Destination URL (defaults to brand website)"
                value={destUrl}
                onChange={(e) => setDestUrl(e.target.value)}
                className="rounded-xl border border-stone-300 px-3 py-2"
              />
            )}
          </div>

          {targetType === 'whatsapp' && (
            <input
              placeholder="Pre-filled message (e.g. Hi, I saw the Banarasi silk Reel)"
              value={prefill}
              onChange={(e) => setPrefill(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2"
            />
          )}

          <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-bold text-white">
            <Plus className="h-3.5 w-3.5" /> Create Tracked Link
          </button>
        </form>

        <div className="space-y-3">
          {brandLinks.map((link) => (
            <div key={link.code} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-extrabold text-slate-800">/l/{link.code}</span>
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-bold uppercase text-teal-800">{link.targetType}</span>
                  {link.platform && <span className="font-semibold capitalize text-slate-500">{link.platform}</span>}
                </div>
                <p className="text-sm font-bold text-slate-900">{link.label}</p>
                <p className="truncate max-w-md text-slate-500">
                  {link.targetType === 'whatsapp'
                    ? buildWhatsAppUrl(link.whatsappPhone || '', link.prefillMessage || '')
                    : link.destinationUrl}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-extrabold text-slate-900">{link.clicks} clicks</span>
                <button
                  type="button"
                  onClick={() => recordTrackedClick(link.code)}
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-1.5 font-bold text-slate-700 hover:bg-stone-50"
                >
                  <MousePointerClick className="h-3.5 w-3.5" /> Test Click
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Link-in-Bio / Mini-Site Preview */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-2">
        <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
          Hosted Link-in-Bio Mini-Site (/b/{brand.slug})
        </p>
        <div
          className="mt-3 rounded-3xl border border-stone-200 p-5 space-y-4"
          style={{ backgroundColor: brand.creative.backgroundColor }}
        >
          <div className="text-center space-y-1">
            <div
              className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-base font-black text-white"
              style={{ backgroundColor: brand.creative.primaryColor }}
            >
              {brand.name.slice(0, 2).toUpperCase()}
            </div>
            <h2 className="text-base font-black" style={{ color: brand.creative.primaryColor }}>
              {brand.linkInBio.headline}
            </h2>
            <p className="text-xs text-slate-600">{brand.linkInBio.bio}</p>
          </div>

          <div className="space-y-2.5">
            {brand.linkInBio.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white p-3 text-xs shadow-xs"
              >
                <div>
                  <p className="font-bold text-slate-900">{item.title}</p>
                  {item.tag && <span className="text-[11px] font-semibold text-slate-500">{item.tag}</span>}
                </div>
                {item.whatsappText ? (
                  <MessageCircle className="h-4 w-4 text-emerald-700" />
                ) : (
                  <ExternalLink className="h-4 w-4 text-slate-500" />
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold text-white"
            style={{ backgroundColor: brand.creative.primaryColor }}
          >
            <MessageCircle className="h-4 w-4" /> {brand.linkInBio.whatsappCtaLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
