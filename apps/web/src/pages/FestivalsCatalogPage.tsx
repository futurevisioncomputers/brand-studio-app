import { useState } from 'react';
import { CalendarHeart, Plus, ShoppingBag } from 'lucide-react';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { formatShortIstDateChip, istDateKeyOffset, openNativePicker } from '../components/ui/DateTimeControls';
import { InfoTip } from '../components/ui/InfoTip';
import { EmptyStateCard, Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { InteractiveToggleCard } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

export default function FestivalsCatalogPage() {
  const { visibleBrands, activeBrand, festivals, addFestivalEvent, importShopifyArrival, setActiveTab, showHelpIcons, showToast } =
    useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  const [eventDrawerOpen, setEventDrawerOpen] = useState(false);
  const [festName, setFestName] = useState('');
  const [festDate, setFestDate] = useState(() => istDateKeyOffset(7));
  const [festCategory, setFestCategory] = useState<'festival' | 'admission' | 'batch' | 'sale'>('festival');
  const [extraSlots, setExtraSlots] = useState(2);

  const [prodTitle, setProdTitle] = useState('Royal Maroon Katan Silk Saree');
  const [prodHandle, setProdHandle] = useState('royal-maroon-katan-silk');
  const [prodPrice, setProdPrice] = useState('7,800');
  const [prodTag, setProdTag] = useState('Pure Katan Silk');
  const [inStock, setInStock] = useState(true);

  if (!brand) return null;

  const brandFestivals = activeBrand ? festivals.filter((f) => f.brandId === activeBrand.id) : festivals;
  const hasShopify = brand.websiteCms.type === 'shopify_blog' || Boolean(brand.shopifyIntegration?.connected);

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
    showToast({ message: `Added season event "${festName.trim()}".` });
    setFestName('');
    setEventDrawerOpen(false);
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
    showToast({ message: `Created draft from "${prodTitle.trim()}".`, actionLabel: 'Open Calendar', onAction: () => setActiveTab('calendar') });
    setActiveTab('calendar');
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          <BrandAvatar brand={brand} size="lg" />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Festivals &amp; products — {brand.name}</h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Plan busy festival or admission days (+extra daily slots){hasShopify ? ' and turn Shopify products into drafts.' : '.'}
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setEventDrawerOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Add event
          </button>
          <InfoTip helpId="festivals.event" label="Add event" visible={showHelpIcons} />
        </span>
      </div>

      {/* Season Events List */}
      <section className="space-y-4">
        <h2 className="text-base font-extrabold text-slate-900">Upcoming seasons &amp; batch launches</h2>
        {brandFestivals.length === 0 ? (
          <EmptyStateCard
            icon={<CalendarHeart className="h-6 w-6 text-rose-600" />}
            title="No season events yet"
            description="Add a festival, sale, or new batch date to allow extra daily posts on peak days."
            actionLabel="Add event"
            onAction={() => setEventDrawerOpen(true)}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {brandFestivals.map((f) => {
              const fb = visibleBrands.find((b) => b.id === f.brandId);
              return (
                <div key={f.id} className="flex items-center justify-between rounded-3xl border border-stone-200 bg-white p-5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {fb && <BrandAvatar brand={fb} size="sm" />}
                      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold capitalize text-rose-800">
                        {f.category}
                      </span>
                    </div>
                    <p className="text-base font-extrabold text-slate-900">{f.name}</p>
                    <p className="text-xs text-slate-500">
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
        )}
      </section>

      {/* Shopify Product Draft Generator (ONLY shown for brands with Shopify per Section 5.5) */}
      {hasShopify && (
        <form onSubmit={simulateShopifyArrival} className="max-w-2xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
          <div className="flex items-center gap-1">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
              <ShoppingBag className="h-5 w-5 text-emerald-700" /> Turn a Shopify product into a post
            </h2>
            <InfoTip helpId="festivals.shopifyDraft" label="Shopify product draft" visible={showHelpIcons} />
          </div>

          <Field label="Product title" helpId="festivals.productTitle" showHelpIcons={showHelpIcons}>
            <input
              required
              placeholder={HELP_TEXT['festivals.productTitle'].placeholder}
              value={prodTitle}
              onChange={(e) => setProdTitle(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Product URL slug (handle)" helpId="festivals.productSlug" showHelpIcons={showHelpIcons}>
              <input
                placeholder={HELP_TEXT['festivals.productSlug'].placeholder}
                value={prodHandle}
                onChange={(e) => setProdHandle(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>
            <Field label="Price (INR)" helpId="festivals.productPrice" showHelpIcons={showHelpIcons}>
              <input
                placeholder={HELP_TEXT['festivals.productPrice'].placeholder}
                value={prodPrice}
                onChange={(e) => setProdPrice(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>
          </div>

          <Field label="Fabric or highlight tag" helpId="festivals.productTag" showHelpIcons={showHelpIcons}>
            <input
              placeholder={HELP_TEXT['festivals.productTag'].placeholder}
              value={prodTag}
              onChange={(e) => setProdTag(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <InteractiveToggleCard
            title="Product is in stock"
            description="Automatically skips sold-out products so you never promote unavailable stock."
            checked={inStock}
            onChange={setInStock}
            onSummary="Creates a Waiting for approval post and Pinterest pin."
            offSummary="Marks the draft as Skipped because the product is sold out."
          />

          <button
            type="submit"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" /> Create draft from product
          </button>
        </form>
      )}

      {/* Add Event Drawer */}
      <SlideOverDrawer
        open={eventDrawerOpen}
        title={`Add season event — ${brand.name}`}
        subtitle="Adds extra daily post slots on busy dates without changing your year-round limit."
        onClose={() => setEventDrawerOpen(false)}
      >
        <form onSubmit={saveFestival} className="space-y-5">
          <Field label="Event name" helpId="festivals.eventName" showHelpIcons={showHelpIcons}>
            <input
              required
              placeholder={HELP_TEXT['festivals.eventName'].placeholder}
              value={festName}
              onChange={(e) => setFestName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field label="Event date" helpId="festivals.eventDate" showHelpIcons={showHelpIcons}>
            <input
              type="date"
              aria-label="Event date"
              value={festDate}
              onClick={(e) => openNativePicker(e.currentTarget)}
              onChange={(e) => setFestDate(e.target.value)}
              className="w-full cursor-pointer rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 font-semibold text-slate-900 hover:border-teal-600"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { label: 'Today', key: istDateKeyOffset(0) },
                { label: 'Tomorrow', key: istDateKeyOffset(1) },
                { label: '+7 days', key: istDateKeyOffset(7) },
                { label: '+14 days', key: istDateKeyOffset(14) },
                { label: '+30 days', key: istDateKeyOffset(30) },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setFestDate(opt.key)}
                  className={`rounded-xl border px-2.5 py-1 text-xs font-bold transition ${
                    festDate === opt.key
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-stone-300 bg-stone-50 text-slate-700 hover:border-teal-600 hover:bg-teal-50'
                  }`}
                >
                  {opt.label} ({formatShortIstDateChip(opt.key)})
                </button>
              ))}
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" helpId="festivals.eventCategory" showHelpIcons={showHelpIcons}>
              <select
                value={festCategory}
                onChange={(e) => setFestCategory(e.target.value as 'festival' | 'admission' | 'batch' | 'sale')}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
              >
                <option value="festival">Festival</option>
                <option value="admission">Admission</option>
                <option value="batch">Batch Launch</option>
                <option value="sale">Sale</option>
              </select>
            </Field>
            <Field label="Extra posts allowed that day" helpId="festivals.extraSlots" showHelpIcons={showHelpIcons}>
              <input
                type="number"
                min={1}
                max={5}
                placeholder={HELP_TEXT['festivals.extraSlots'].placeholder}
                value={extraSlots}
                onChange={(e) => setExtraSlots(Number(e.target.value))}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>
          </div>

          <button
            type="submit"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Save season event
          </button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
