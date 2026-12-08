import { useState } from 'react';
import { CalendarHeart, Plus, ShoppingBag } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function FestivalsCatalogPage() {
  const { visibleBrands, activeBrand, festivals, addFestivalEvent, importShopifyArrival, setActiveTab } = useStudio();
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Festivals, Seasons & Shopify Arrivals — {brand.name}</h1>
        <p className="text-xs text-slate-500">
          Plan festive/admission peaks (+extra slots) and turn Shopify new arrivals directly into draft posts & Pinterest pins.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <form onSubmit={saveFestival} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 text-xs">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <CalendarHeart className="h-4 w-4 text-rose-700" /> Add Festival / Admission / Batch Event
            </h2>
            <input
              required
              placeholder="Event name (e.g. Navratri Drop or January Batch)"
              value={festName}
              onChange={(e) => setFestName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-3 gap-2">
              <input type="date" value={festDate} onChange={(e) => setFestDate(e.target.value)} className="rounded-xl border border-stone-300 px-2.5 py-2" />
              <select value={festCategory} onChange={(e) => setFestCategory(e.target.value as 'festival' | 'admission' | 'batch' | 'sale')} className="rounded-xl border border-stone-300 px-2 py-2">
                <option value="festival">Festival</option>
                <option value="admission">Admission</option>
                <option value="batch">Batch Launch</option>
                <option value="sale">Sale</option>
              </select>
              <input type="number" min={1} max={5} value={extraSlots} onChange={(e) => setExtraSlots(Number(e.target.value))} placeholder="Extra slots" className="rounded-xl border border-stone-300 px-3 py-2" />
            </div>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-bold text-white">
              <Plus className="h-3.5 w-3.5" /> Add Season Event
            </button>
          </form>

          <div className="space-y-2.5">
            {brandFestivals.map((f) => {
              const fb = visibleBrands.find((b) => b.id === f.brandId);
              return (
                <div key={f.id} className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white p-4 text-xs">
                  <div>
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-rose-800">
                      {fb?.name} · {f.category}
                    </span>
                    <p className="mt-1 text-sm font-extrabold text-slate-900">{f.name}</p>
                    <p className="text-slate-500">{f.date}{f.notes ? ` · ${f.notes}` : ''}</p>
                  </div>
                  <span className="rounded-xl bg-amber-100 px-3 py-1 font-extrabold text-amber-900">
                    +{f.extraSlots} slots
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <form onSubmit={simulateShopifyArrival} className="h-fit rounded-2xl border border-stone-200 bg-white p-5 space-y-3 text-xs">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <ShoppingBag className="h-4 w-4 text-emerald-700" /> Shopify New Arrival → Draft Post & Pin
          </h2>
          <p className="text-slate-500">
            Connected Shopify stores ({brand.websiteCms.type === 'shopify_blog' ? brand.website : 'configure in Rulebook'}) send new products here to auto-create pending posts/pins and skip sold-out items.
          </p>
          <input
            required
            placeholder="Product Title"
            value={prodTitle}
            onChange={(e) => setProdTitle(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Product handle" value={prodHandle} onChange={(e) => setProdHandle(e.target.value)} className="rounded-xl border border-stone-300 px-3 py-2" />
            <input placeholder="Price (INR)" value={prodPrice} onChange={(e) => setProdPrice(e.target.value)} className="rounded-xl border border-stone-300 px-3 py-2" />
          </div>
          <input placeholder="Fabric / Tag" value={prodTag} onChange={(e) => setProdTag(e.target.value)} className="w-full rounded-xl border border-stone-300 px-3 py-2" />
          <label className="flex items-center gap-2 font-semibold text-slate-700">
            <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} />
            In Stock (uncheck to test Sold-Out auto-skip flag)
          </label>
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800">
            <Plus className="h-3.5 w-3.5" /> Generate Draft from Product
          </button>
        </form>
      </div>
    </div>
  );
}
