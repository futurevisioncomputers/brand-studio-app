import { useEffect, useState } from 'react';
import { buildWhatsAppUrl, type LinkInBioItem, type SocialPlatform } from '@brand-studio/shared';
import { Check, Copy, ExternalLink, Globe, Link2, MessageCircle, MousePointerClick, Plus, Trash2 } from 'lucide-react';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { InfoTip } from '../components/ui/InfoTip';
import { EmptyStateCard, Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { InteractiveOptionCards, InteractiveToggleCard, type OptionCardSpec } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

const LINK_TYPE_OPTIONS: OptionCardSpec<'whatsapp' | 'url'>[] = [
  {
    value: 'whatsapp',
    title: 'WhatsApp chat',
    shortDesc: 'Opens WhatsApp with a pre-filled customer message.',
    whenToChoose: 'Best for quick enquiries, saree orders, and admissions.',
    outcomeBadge: 'Direct WhatsApp',
    outcomeTone: 'emerald',
    icon: <MessageCircle className="h-4 w-4" />,
  },
  {
    value: 'url',
    title: 'Website URL',
    shortDesc: 'Counts clicks and sends visitors to any webpage.',
    whenToChoose: 'Best for Shopify product pages or blog articles.',
    outcomeBadge: 'Tracked Web Link',
    outcomeTone: 'teal',
    icon: <Globe className="h-4 w-4" />,
  },
];

export default function LinkInBioPage() {
  const {
    visibleBrands,
    activeBrand,
    trackedLinks,
    can,
    showHelpIcons,
    showToast,
    updateBrand,
    saveBrandPatch,
    createTrackedLink,
    toggleTrackedLinkInBio,
    recordTrackedClick,
  } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  const [tab, setTab] = useState<'bio' | 'links'>('bio');
  const [linkDrawerOpen, setLinkDrawerOpen] = useState(false);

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
  const [copiedPublicUrl, setCopiedPublicUrl] = useState(false);

  useEffect(() => {
    if (!brand) return;
    setPublished(Boolean(brand.linkInBio.published));
    setWhatsappNumber(brand.whatsappNumber ?? '');
    setHeadline(brand.linkInBio.headline);
    setBioText(brand.linkInBio.bio);
    setCtaLabel(brand.linkInBio.whatsappCtaLabel);
    setItems(brand.linkInBio.items);
  }, [brand?.id]);

  // Fix 54: the other fields save with "Save bio page"; an unsaved change is shown, and closing the tab warns.
  const unsaved = Boolean(
    brand &&
      (whatsappNumber !== (brand.whatsappNumber ?? '') ||
        headline !== brand.linkInBio.headline ||
        bioText !== brand.linkInBio.bio ||
        ctaLabel !== brand.linkInBio.whatsappCtaLabel ||
        JSON.stringify(items) !== JSON.stringify(brand.linkInBio.items)),
  );
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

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
    showToast({ message: `Created tracked link for "${label.trim()}".` });
    setLabel('');
    setDestUrl('');
    setPrefill('');
    setShowInBio(false);
    setLinkDrawerOpen(false);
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

  // Fix 54: the live switch saves the moment it changes; a failed save turns it back and says why.
  async function changePublished(next: boolean) {
    if (!canEditMiniSite) return;
    setPublished(next);
    try {
      await saveBrandPatch(brand.id, { linkInBio: { ...brand.linkInBio, published: next } });
      showToast({
        message: next ? `Page is live at ${publicPath}.` : `Page hidden: ${publicPath} shows Page Not Found.`,
      });
    } catch (err) {
      setPublished(!next);
      showToast({ message: `Could not save the page switch: ${err instanceof Error ? err.message : 'unknown error'}` });
    }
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
    showToast({
      message: published
        ? `Published live bio page at ${publicPath}.`
        : `Saved bio page as hidden (${publicPath}).`,
    });
  }

  function copyPublicUrl() {
    navigator.clipboard?.writeText(publicUrl).catch(() => {});
    setCopiedPublicUrl(true);
    showToast({ message: 'Copied public bio URL.' });
    window.setTimeout(() => setCopiedPublicUrl(false), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          <BrandAvatar brand={brand} size="lg" />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Bio page &amp; links — {brand.name}</h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Your public storefront at <code>{publicPath}</code> and tracked short links.
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setLinkDrawerOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> New link
          </button>
          <InfoTip helpId="bio.newLink" label="New tracked link" visible={showHelpIcons} />
        </span>
      </div>

      {/* Two Tabs */}
      <div role="tablist" aria-label="Bio page and links tabs" className="flex gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'bio'}
          onClick={() => setTab('bio')}
          className={`min-h-11 rounded-xl border px-5 py-2 text-sm font-bold transition ${
            tab === 'bio' ? 'border-slate-900 bg-slate-900 text-white' : 'border-stone-200 bg-white text-slate-700'
          }`}
        >
          Bio page
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'links'}
          onClick={() => setTab('links')}
          className={`min-h-11 rounded-xl border px-5 py-2 text-sm font-bold transition ${
            tab === 'links' ? 'border-slate-900 bg-slate-900 text-white' : 'border-stone-200 bg-white text-slate-700'
          }`}
        >
          Tracked links ({brandLinks.length})
        </button>
      </div>

      {tab === 'bio' && (
        <div className="grid gap-8 xl:grid-cols-12">
          <div className="xl:col-span-7">
            {canEditMiniSite ? (
              <form onSubmit={saveMiniSite} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
                <div className="flex items-center gap-1">
                  <h2 className="text-base font-extrabold text-slate-900">Bio page visibility</h2>
                  <InfoTip helpId="bio.publishToggle" label="Page visibility" visible={showHelpIcons} />
                </div>

                <InteractiveToggleCard
                  title={published ? 'Page is live' : 'Page is hidden'}
                  description="Controls whether visitors opening your bio link can view the mini-site."
                  checked={published}
                  onChange={(next) => void changePublished(next)}
                  onSummary={`Publicly live at ${publicPath} with cards and enquiry form.`}
                  offSummary={`Hidden draft — ${publicPath} shows Page Not Found.`}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Bio headline" helpId="bio.headline" showHelpIcons={showHelpIcons}>
                    <input
                      placeholder={HELP_TEXT['bio.headline'].placeholder}
                      value={headline}
                      onChange={(e) => setHeadline(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                    />
                  </Field>
                  <Field label="WhatsApp number (+91...)" helpId="bio.whatsapp" showHelpIcons={showHelpIcons}>
                    <input
                      placeholder={HELP_TEXT['bio.whatsapp'].placeholder}
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Short description" helpId="bio.subtitle" showHelpIcons={showHelpIcons}>
                    <input
                      placeholder={HELP_TEXT['bio.subtitle'].placeholder}
                      value={bioText}
                      onChange={(e) => setBioText(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                    />
                  </Field>
                  <Field label="WhatsApp button text" helpId="bio.ctaLabel" showHelpIcons={showHelpIcons}>
                    <input
                      placeholder={HELP_TEXT['bio.ctaLabel'].placeholder}
                      value={ctaLabel}
                      onChange={(e) => setCtaLabel(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                    />
                  </Field>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
                  <p className="text-sm font-extrabold text-slate-900">Featured cards ({items.length})</p>
                  {items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5">
                      <div>
                        <span className="text-sm font-bold text-slate-900">{item.title}</span>
                        {item.tag && <span className="ml-2 text-xs text-slate-500">[{item.tag}]</span>}
                        {item.priceLabel && <span className="ml-2 text-xs font-bold text-amber-800">{item.priceLabel}</span>}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.title}`}
                        onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                        className="rounded-lg p-1.5 text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}

                  <div className="grid gap-3 pt-2 sm:grid-cols-4 text-xs">
                    <Field label="Card title" helpId="bio.cardTitle" showHelpIcons={showHelpIcons} className="sm:col-span-2">
                      <input
                        placeholder={HELP_TEXT['bio.cardTitle'].placeholder}
                        value={newItemTitle}
                        onChange={(e) => setNewItemTitle(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
                      />
                    </Field>
                    <Field label="Tag" helpId="bio.cardTag" showHelpIcons={showHelpIcons}>
                      <input
                        placeholder={HELP_TEXT['bio.cardTag'].placeholder}
                        value={newItemTag}
                        onChange={(e) => setNewItemTag(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
                      />
                    </Field>
                    <Field label="Price" helpId="bio.cardPrice" showHelpIcons={showHelpIcons}>
                      <input
                        placeholder={HELP_TEXT['bio.cardPrice'].placeholder}
                        value={newItemPrice}
                        onChange={(e) => setNewItemPrice(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
                      />
                    </Field>
                    <Field label="Tap action" helpId="bio.cardAction" showHelpIcons={showHelpIcons} className="sm:col-span-3">
                      <input
                        placeholder={HELP_TEXT['bio.cardAction'].placeholder}
                        value={newItemAction}
                        onChange={(e) => setNewItemAction(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
                      />
                    </Field>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={handleAddShowcaseItem}
                        className="inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white px-3 font-bold text-slate-800 hover:bg-stone-100"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add card
                      </button>
                    </div>
                  </div>
                </div>

                {unsaved && (
                  <p role="status" className="rounded-xl bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
                    Unsaved changes: press "Save bio page" to keep them.
                  </p>
                )}
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
                >
                  Save bio page
                </button>
              </form>
            ) : (
              <div className="rounded-3xl border border-stone-200 bg-white p-6 text-sm text-slate-600">
                Only Managers or Admins can edit the public bio page.
              </div>
            )}
          </div>

          {/* Phone Preview */}
          <div className="xl:col-span-5">
            <div className="sticky top-24 rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Phone preview ({publicPath})
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyPublicUrl}
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-bold text-slate-700"
                  >
                    {copiedPublicUrl ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedPublicUrl ? 'Copied' : 'Copy URL'}
                  </button>
                  <a
                    href={publicPath}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Open Live <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div
                className="rounded-3xl border border-stone-200 p-6 space-y-5 shadow-inner"
                style={{ backgroundColor: brand.creative.backgroundColor }}
              >
                <div className="flex flex-col items-center text-center space-y-2">
                  <BrandAvatar brand={brand} size="lg" />
                  <h2 className="text-lg font-black" style={{ color: brand.creative.primaryColor }}>
                    {headline || brand.linkInBio.headline}
                  </h2>
                  <p className="text-xs text-slate-600">{bioText || brand.linkInBio.bio}</p>
                </div>

                <div className="space-y-2.5">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white p-3.5 text-xs shadow-2xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900">{item.title}</p>
                        {(item.tag || item.priceLabel) && (
                          <div className="mt-0.5 flex gap-2">
                            {item.tag && <span className="text-slate-500">{item.tag}</span>}
                            {item.priceLabel && <span className="font-bold text-amber-800">{item.priceLabel}</span>}
                          </div>
                        )}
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
                  className="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold text-white"
                  style={{ backgroundColor: brand.creative.primaryColor }}
                >
                  <MessageCircle className="h-4 w-4" /> {ctaLabel || brand.linkInBio.whatsappCtaLabel}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'links' && (
        <div className="space-y-4">
          {brandLinks.length === 0 ? (
            <EmptyStateCard
              icon={<Link2 className="h-6 w-6" />}
              title="No tracked links yet"
              description="Create a short /l/ link for WhatsApp chats or product pages to count clicks per post."
              actionLabel="New link"
              onAction={() => setLinkDrawerOpen(true)}
            />
          ) : (
            brandLinks.map((link) => (
              <div key={link.code} className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-stone-200 bg-white p-5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded-full bg-stone-100 px-3 py-1 font-extrabold text-slate-800">/l/{link.code}</span>
                    <span className="rounded-full bg-teal-50 px-3 py-1 font-bold uppercase text-teal-800">{link.targetType}</span>
                    {link.platform && <span className="font-semibold capitalize text-slate-500">{link.platform}</span>}
                  </div>
                  <p className="text-base font-bold text-slate-900">{link.label}</p>
                  <p className="max-w-md truncate text-xs text-slate-500">
                    {link.targetType === 'whatsapp'
                      ? buildWhatsAppUrl(link.whatsappPhone || '', link.prefillMessage || '')
                      : link.destinationUrl}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleTrackedLinkInBio(link.code, !link.showInBio)}
                    className={`min-h-10 rounded-xl border px-3 py-1.5 font-bold ${
                      link.showInBio
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-stone-300 bg-stone-50 text-slate-600'
                    }`}
                  >
                    {link.showInBio ? 'Shown on bio' : 'Post only'}
                  </button>
                  <span className="font-extrabold text-slate-900">{link.clicks} clicks</span>
                  <button
                    type="button"
                    onClick={() => recordTrackedClick(link.code)}
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-stone-300 px-3 py-1.5 font-bold text-slate-700 hover:bg-stone-50"
                  >
                    <MousePointerClick className="h-3.5 w-3.5" /> Test click
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* New Tracked Link Slide-Over Drawer */}
      <SlideOverDrawer
        open={linkDrawerOpen}
        title="New tracked link"
        subtitle={`Creates a short /l/ link for ${brand.name}.`}
        onClose={() => setLinkDrawerOpen(false)}
      >
        <form onSubmit={addLink} className="space-y-5">
          <InteractiveOptionCards
            label="Link destination"
            value={targetType}
            onChange={setTargetType}
            options={LINK_TYPE_OPTIONS}
            columns={2}
          />

          <Field label="Link name" helpId="bio.linkName" showHelpIcons={showHelpIcons}>
            <input
              required
              placeholder={HELP_TEXT['bio.linkName'].placeholder}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field label="Source platform" helpId="bio.linkPlatform" showHelpIcons={showHelpIcons}>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as SocialPlatform)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
            >
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
              <option value="linkedin">LinkedIn</option>
              <option value="pinterest">Pinterest</option>
              <option value="youtube">YouTube</option>
            </select>
          </Field>

          {targetType === 'whatsapp' ? (
            <>
              <Field label="WhatsApp number (+91...)" helpId="bio.whatsapp" showHelpIcons={showHelpIcons}>
                <input
                  placeholder={HELP_TEXT['bio.whatsapp'].placeholder}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
              <Field label="Pre-filled customer message" helpId="bio.linkPrefill" showHelpIcons={showHelpIcons}>
                <input
                  placeholder={HELP_TEXT['bio.linkPrefill'].placeholder}
                  value={prefill}
                  onChange={(e) => setPrefill(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
            </>
          ) : (
            <Field label="Destination URL" helpId="bio.linkUrl" showHelpIcons={showHelpIcons}>
              <input
                placeholder={HELP_TEXT['bio.linkUrl'].placeholder}
                value={destUrl}
                onChange={(e) => setDestUrl(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>
          )}

          <label className="flex cursor-pointer items-center justify-between gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-sm font-semibold text-slate-800">
            <span className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={showInBio}
                onChange={(e) => setShowInBio(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              <span>Also feature this link on the public bio page</span>
            </span>
            <InfoTip helpId="bio.linkShowInBio" label="Feature link on bio page" visible={showHelpIcons} />
          </label>

          <button
            type="submit"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Create tracked link
          </button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
