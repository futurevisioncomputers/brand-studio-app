import { useEffect, useState } from 'react';
import { buildWhatsAppUrl, type LinkInBioItem, type SocialPlatform } from '@brand-studio/shared';
import { Check, Copy, ExternalLink, MessageCircle, MousePointerClick, Plus, Trash2 } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function LinkInBioPage() {
  const { visibleBrands, activeBrand, trackedLinks, can, updateBrand, createTrackedLink, toggleTrackedLinkInBio, recordTrackedClick } =
    useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  const [label, setLabel] = useState('');
  const [targetType, setTargetType] = useState<'url' | 'whatsapp'>('whatsapp');
  const [destUrl, setDestUrl] = useState('');
  const [phone, setPhone] = useState('');
  const [prefill, setPrefill] = useState('');
  const [platform, setPlatform] = useState<SocialPlatform>('instagram');
  const [showInBio, setShowInBio] = useState(false);

  const [published, setPublished] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [headline, setHeadline] = useState('');
  const [bioText, setBioText] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [items, setItems] = useState<LinkInBioItem[]>([]);
  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemTag, setNewItemTag] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemAction, setNewItemAction] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [copiedPublicUrl, setCopiedPublicUrl] = useState(false);

  useEffect(() => {
    if (!brand) return;
    setPublished(Boolean(brand.linkInBio.published));
    setWhatsappNumber(brand.whatsappNumber ?? '');
    setHeadline(brand.linkInBio.headline);
    setBioText(brand.linkInBio.bio);
    setCtaLabel(brand.linkInBio.whatsappCtaLabel);
    setItems(brand.linkInBio.items);
    setSavedMsg(null);
  }, [brand?.id]);

  if (!brand) return null;

  const brandLinks = trackedLinks.filter((l) => l.brandId === brand.id);
  const canEditMiniSite = can('edit_brand_settings', brand.id);
  const publicPath = `/b/${brand.slug}`;
  const publicUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://fv-brand-studio.web.app'}${publicPath}`;

  function addLink(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    createTrackedLink({
      brandId: brand.id,
      label,
      targetType,
      destinationUrl: destUrl || brand.website,
      whatsappPhone: phone || whatsappNumber,
      prefillMessage: prefill,
      platform,
      showInBio,
    });
    setLabel('');
    setDestUrl('');
    setPrefill('');
    setShowInBio(false);
  }

  function handleAddShowcaseItem() {
    if (!newItemTitle.trim()) return;
    const actionVal = newItemAction.trim();
    const isUrl = /^https?:\/\//i.test(actionVal);
    const created: LinkInBioItem = {
      id: `item-${Date.now().toString(36)}`,
      title: newItemTitle.trim(),
      ...(newItemTag.trim() ? { tag: newItemTag.trim() } : {}),
      ...(newItemPrice.trim() ? { priceLabel: newItemPrice.trim() } : {}),
      ...(actionVal ? (isUrl ? { url: actionVal } : { whatsappText: actionVal }) : {}),
    };
    setItems((prev) => [...prev, created]);
    setNewItemTitle('');
    setNewItemTag('');
    setNewItemPrice('');
    setNewItemAction('');
  }

  function saveMiniSite(e: React.FormEvent) {
    e.preventDefault();
    if (!canEditMiniSite) return;
    updateBrand(brand.id, {
      whatsappNumber: whatsappNumber.trim() || undefined,
      linkInBio: {
        published,
        headline: headline.trim() || brand.name,
        bio: bioText.trim(),
        whatsappCtaLabel: ctaLabel.trim() || 'Message on WhatsApp',
        items,
      },
    });
    setSavedMsg(
      published
        ? `Published live mini-site at ${publicPath} (10-min cache refreshed).`
        : `Saved mini-site as unpublished/private (${publicPath} returns Not Found).`,
    );
  }

  function copyPublicUrl() {
    navigator.clipboard?.writeText(publicUrl).catch(() => {});
    setCopiedPublicUrl(true);
    window.setTimeout(() => setCopiedPublicUrl(false), 1800);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Link-in-Bio Mini-Site & Tracked Links — {brand.name}</h1>
          <p className="text-xs text-slate-500">
            Public mini-site at <code>{publicPath}</code> works without sign-in as a client storefront & enquiry page, plus tracked <code>/l/code</code> links.
          </p>
        </div>

        {canEditMiniSite && (
          <form onSubmit={saveMiniSite} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">Edit Hosted Mini-Site ({publicPath})</h2>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-stone-300 bg-stone-50 px-3 py-1.5 font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(e) => setPublished(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-stone-300"
                />
                <span>Publish page publicly ({published ? 'ON' : 'OFF'})</span>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block font-bold text-slate-700">
                Mini-Site Headline
                <input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal text-slate-900"
                />
              </label>
              <label className="block font-bold text-slate-700">
                Official WhatsApp Number (+91...)
                <input
                  placeholder="+919876543210"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal text-slate-900"
                />
              </label>
            </div>
            <label className="block font-bold text-slate-700">
              Bio / Storefront Description
              <input
                value={bioText}
                onChange={(e) => setBioText(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal text-slate-900"
              />
            </label>
            <label className="block font-bold text-slate-700">
              WhatsApp CTA Button Text
              <input
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-normal text-slate-900"
              />
            </label>

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-2">
              <p className="font-extrabold text-slate-800">Showcase Cards ({items.length})</p>
              {items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                  <div>
                    <span className="font-bold text-slate-900">{item.title}</span>
                    {item.tag && <span className="ml-2 text-slate-500">[{item.tag}]</span>}
                    {item.priceLabel && <span className="ml-2 font-semibold text-amber-800">{item.priceLabel}</span>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                    className="rounded-lg p-1 text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="grid gap-2 pt-1 sm:grid-cols-4">
                <input
                  placeholder="Card title (e.g. Haldi Saree)"
                  value={newItemTitle}
                  onChange={(e) => setNewItemTitle(e.target.value)}
                  className="rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 sm:col-span-2"
                />
                <input
                  placeholder="Tag (New Drop)"
                  value={newItemTag}
                  onChange={(e) => setNewItemTag(e.target.value)}
                  className="rounded-xl border border-stone-300 bg-white px-2.5 py-1.5"
                />
                <input
                  placeholder="Price (₹3,499)"
                  value={newItemPrice}
                  onChange={(e) => setNewItemPrice(e.target.value)}
                  className="rounded-xl border border-stone-300 bg-white px-2.5 py-1.5"
                />
                <input
                  placeholder="WhatsApp pre-fill text OR https:// link"
                  value={newItemAction}
                  onChange={(e) => setNewItemAction(e.target.value)}
                  className="rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 sm:col-span-3"
                />
                <button
                  type="button"
                  onClick={handleAddShowcaseItem}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 font-bold text-slate-800 hover:bg-stone-100"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Card
                </button>
              </div>
            </div>

            {savedMsg && <p className="font-semibold text-emerald-700">{savedMsg}</p>}
            <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800">
              Save Mini-Site Settings
            </button>
          </form>
        )}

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

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={showInBio}
              onChange={(e) => setShowInBio(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-stone-300"
            />
            Feature this link on public Link-in-Bio page (leave unchecked for single-post links)
          </label>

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
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleTrackedLinkInBio(link.code, !link.showInBio)}
                  className={`rounded-xl border px-2.5 py-1.5 font-bold ${
                    link.showInBio
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-stone-300 bg-stone-50 text-slate-600'
                  }`}
                >
                  {link.showInBio ? 'On Bio' : 'Single-Post Only'}
                </button>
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

      {/* Live Public Link-in-Bio / Mini-Site Preview */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-2 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
            Hosted Link-in-Bio Mini-Site ({publicPath})
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={copyPublicUrl}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-stone-50"
            >
              {copiedPublicUrl ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
              {copiedPublicUrl ? 'Copied' : 'Copy URL'}
            </button>
            <a
              href={publicPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
            >
              Open Live <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
        <p className="text-[11px] text-slate-500">
          Public CDN & client cache updates within ~10 minutes after publishing or editing.
        </p>

        <div
          className="rounded-3xl border border-stone-200 p-5 space-y-4"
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
              {headline || brand.linkInBio.headline}
            </h2>
            <p className="text-xs text-slate-600">{bioText || brand.linkInBio.bio}</p>
          </div>

          <div className="space-y-2.5">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white p-3 text-xs shadow-xs"
              >
                <div>
                  <p className="font-bold text-slate-900">{item.title}</p>
                  <div className="flex gap-1.5">
                    {item.tag && <span className="text-[11px] font-semibold text-slate-500">{item.tag}</span>}
                    {item.priceLabel && <span className="text-[11px] font-bold text-amber-800">{item.priceLabel}</span>}
                  </div>
                </div>
                {item.whatsappText ? (
                  <MessageCircle className="h-4 w-4 text-emerald-700" />
                ) : (
                  <ExternalLink className="h-4 w-4 text-slate-500" />
                )}
              </div>
            ))}
          </div>

          <div
            className="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold text-white"
            style={{ backgroundColor: brand.creative.primaryColor }}
          >
            <MessageCircle className="h-4 w-4" /> {ctaLabel || brand.linkInBio.whatsappCtaLabel}
          </div>
        </div>
      </div>
    </div>
  );
}
