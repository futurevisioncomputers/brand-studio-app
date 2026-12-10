import { useState } from 'react';
import { CalendarHeart, Check, Copy, KeyRound, Plus, ShoppingBag } from 'lucide-react';
import {
  InteractiveGuideTip,
  InteractiveToggleCard,
  StudioPageHeader,
} from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';

export default function FestivalsCatalogPage() {
  const { visibleBrands, activeBrand, festivals, can, addFestivalEvent, importShopifyArrival, saveShopifyWebhook, setActiveTab } =
    useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  const [festName, setFestName] = useState('');
  const [festDate, setFestDate] = useState('2026-12-25');
  const [festCategory, setFestCategory] = useState<'festival' | 'admission' | 'batch' | 'sale'>('festival');
  const [extraSlots, setExtraSlots] = useState(2);

  const [prodTitle, setProdTitle] = useState('Royal Maroon Katan Silk Saree');
  const [prodHandle, setProdHandle] = useState('royal-maroon-katan-silk');
  const [prodPrice, setProdPrice] = useState('7,800');
  const [prodTag, setProdTag] = useState('Pure Katan Silk');
  const [inStock, setInStock] = useState(true);
  const [shopDomain, setShopDomain] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookMsg, setWebhookMsg] = useState('');
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  if (!brand) return null;

  const brandFestivals = activeBrand ? festivals.filter((f) => f.brandId === activeBrand.id) : festivals;

  function saveFestival(e: React.FormEvent) {
    e.preventDefault();
    if (!festName.trim()) return;
    addFestivalEvent({
      brandId: brand.id,
      name: festName.trim(),
      date: festDate,
      category: festCategory,
      extraSlots: Number(extraSlots) || 1,
    });
    setFestName('');
  }

  function simulateShopifyArrival(e: React.FormEvent) {
    e.preventDefault();
    if (!prodTitle.trim()) return;
    importShopifyArrival(brand.id, {
      id: `sh-${Date.now()}`,
      title: prodTitle.trim(),
      handle: prodHandle.trim(),
      priceInr: prodPrice.trim(),
      fabricOrTag: prodTag.trim(),
      inStock,
    });
    setActiveTab('calendar');
  }

  const originBase = typeof window !== 'undefined' ? window.location.origin : 'https://fv-brand-studio.web.app';
  const liveWebhookUrl = `${originBase.includes('localhost') ? 'https://fv-brand-studio.web.app' : originBase}/api/shopifyWebhook?brandId=${brand.id}`;

  async function handleSaveWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (webhookSecret.trim().length < 8) return;
    setWebhookBusy(true);
    setWebhookMsg('');
    try {
      await saveShopifyWebhook(brand.id, shopDomain, webhookSecret.trim());
      setWebhookSecret('');
      setWebhookMsg('Shopify webhook signing secret saved securely (server-only).');
    } catch (err) {
      setWebhookMsg(err instanceof Error ? err.message : 'Failed to save webhook secret.');
    } finally {
      setWebhookBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title={`Festivals, Seasons & Shopify Arrivals — ${brand.name}`}
        subtitle="Plan high-volume seasonal campaigns (+extra daily slots) and turn Shopify product launches directly into social drafts and Pinterest pins."
        brandColor={brand.creative.primaryColor}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        {/* LEFT: SEASONAL EVENTS */}
        <div className="space-y-5">
          <form onSubmit={saveFestival} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-4 text-xs">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <CalendarHeart className="h-5 w-5 text-rose-700" /> Add Festival / Admission / Batch Event
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Temporarily unlocks extra posting slots on key dates without changing your year-round Rulebook limit.
              </p>
            </div>

            <label className="block font-bold text-slate-700">
              Event Name *
              <input
                required
                placeholder="Event name (e.g. Navratri Drop or January Batch)"
                value={festName}
                onChange={(e) => setFestName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block font-bold text-slate-700">
                Date
                <input
                  type="date"
                  value={festDate}
                  onChange={(e) => setFestDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2"
                />
              </label>
              <label className="block font-bold text-slate-700">
                Category
                <select
                  value={festCategory}
                  onChange={(e) => setFestCategory(e.target.value as 'festival' | 'admission' | 'batch' | 'sale')}
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2"
                >
                  <option value="festival">Festival</option>
                  <option value="admission">Admission</option>
                  <option value="batch">Batch Launch</option>
                  <option value="sale">Sale</option>
                </select>
              </label>
              <label className="block font-bold text-slate-700">
                Extra Slots (+/day)
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={extraSlots}
                  onChange={(e) => setExtraSlots(Number(e.target.value))}
                  placeholder="Extra slots"
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2"
                />
              </label>
            </div>

            <button type="submit" className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800">
              <Plus className="h-4 w-4" /> Add Season Event
            </button>
          </form>

          <div className="space-y-3">
            {brandFestivals.map((f) => {
              const fb = visibleBrands.find((b) => b.id === f.brandId);
              return (
                <div key={f.id} className="flex items-center justify-between rounded-3xl border border-stone-200 bg-white p-5 text-xs">
                  <div>
                    <span className="rounded-full bg-rose-50 px-3 py-1 text-[11px] font-extrabold uppercase text-rose-800">
                      {fb?.name} · {f.category}
                    </span>
                    <p className="mt-2 text-base font-extrabold text-slate-900">{f.name}</p>
                    <p className="text-slate-500">
                      {f.date}
                      {f.notes ? ` · ${f.notes}` : ''}
                    </p>
                  </div>
                  <span className="rounded-2xl bg-amber-100 px-3.5 py-1.5 text-xs font-extrabold text-amber-900">
                    +{f.extraSlots} slots
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT: SHOPIFY ARRIVALS & LIVE WEBHOOK */}
        <div className="space-y-5">
          <form onSubmit={simulateShopifyArrival} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-4 text-xs">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <ShoppingBag className="h-5 w-5 text-emerald-700" /> Shopify New Arrival → Draft Post & Pin
              </h2>
              <p className="mt-1 text-slate-500">
                Connected Shopify stores ({brand.websiteCms.type === 'shopify_blog' ? brand.website : 'configure in Rulebook'}) send new products here to auto-create pending posts/pins and skip sold-out items.
              </p>
            </div>

            <input
              required
              placeholder="Product Title"
              value={prodTitle}
              onChange={(e) => setProdTitle(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input placeholder="Product handle" value={prodHandle} onChange={(e) => setProdHandle(e.target.value)} className="rounded-xl border border-stone-300 px-3.5 py-2.5" />
              <input placeholder="Price (INR)" value={prodPrice} onChange={(e) => setProdPrice(e.target.value)} className="rounded-xl border border-stone-300 px-3.5 py-2.5" />
            </div>
            <input placeholder="Fabric / Tag" value={prodTag} onChange={(e) => setProdTag(e.target.value)} className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5" />

            <InteractiveToggleCard
              title="Product Inventory Status (In Stock)"
              description="Prevents promoting items that just sold out."
              checked={inStock}
              onChange={setInStock}
              onSummary="Creates a Pending draft post ready for Manager approval."
              offSummary="Automatically flags the product as Sold-Out / Skipped."
            />

            <button type="submit" className="inline-flex items-center gap-2 rounded-2xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800">
              <Plus className="h-4 w-4" /> Generate Draft from Product
            </button>
          </form>

          {can('manage_connections', brand.id) && (
            <form onSubmit={handleSaveWebhook} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                  <KeyRound className="h-5 w-5 text-slate-700" /> Live Shopify Webhook Setup ({brand.name})
                </h2>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    brand.shopifyIntegration?.connected
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-stone-100 text-slate-600'
                  }`}
                >
                  {brand.shopifyIntegration?.connected
                    ? `Secret Active (••••${brand.shopifyIntegration.lastFour || '****'})`
                    : 'Not Configured'}
                </span>
              </div>

              <InteractiveGuideTip prompt="How do I connect Shopify in 2 minutes?">
                In Shopify Admin → Settings → Notifications → Webhooks, add two JSON webhooks (<strong>Product creation</strong> and <strong>Product update</strong>) pointing to the URL below, then paste Shopify&apos;s signing secret here.
              </InteractiveGuideTip>

              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-2">
                <p className="font-bold text-slate-700">1. Paste this URL in Shopify Admin → Settings → Notifications → Webhooks:</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 overflow-x-auto rounded-xl bg-white px-3 py-2 font-mono text-xs text-slate-800 border border-stone-200">
                    {liveWebhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(liveWebhookUrl).catch(() => {});
                      setCopiedWebhook(true);
                      window.setTimeout(() => setCopiedWebhook(false), 1800);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold text-slate-700 hover:bg-stone-100"
                  >
                    {copiedWebhook ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedWebhook ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Events: <strong>Product creation</strong> &amp; <strong>Product update</strong> (Format: JSON). Signed via{' '}
                  <code>X-Shopify-Hmac-Sha256</code>.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  placeholder={brand.shopifyIntegration?.shopDomain || 'my-store.myshopify.com (optional)'}
                  value={shopDomain}
                  onChange={(e) => setShopDomain(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Shopify Webhook Signing Secret (min 8 chars)"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </div>

              {webhookMsg && <p className="rounded-xl bg-teal-50 px-3.5 py-2.5 font-semibold text-teal-900">{webhookMsg}</p>}

              <button
                type="submit"
                disabled={webhookBusy || webhookSecret.trim().length < 8}
                className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {webhookBusy ? 'Saving Secret…' : 'Save Webhook Signing Secret'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
