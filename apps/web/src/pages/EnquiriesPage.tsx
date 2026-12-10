import { useState } from 'react';
import type { EnquiryStatus } from '@brand-studio/shared';
import { Flame, Inbox, Plus } from 'lucide-react';
import { StudioPageHeader } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';

const STATUS_BADGE: Record<EnquiryStatus, string> = {
  new: 'bg-rose-100 text-rose-800',
  contacted: 'bg-amber-100 text-amber-800',
  converted: 'bg-emerald-100 text-emerald-800',
  lost: 'bg-stone-100 text-slate-600',
};

export default function EnquiriesPage() {
  const { visibleBrands, activeBrand, enquiries, addEnquiry, updateEnquiryStatus } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const scopedAll = activeBrand ? enquiries.filter((e) => e.brandId === activeBrand.id) : enquiries;

  const [statusFilter, setStatusFilter] = useState<'all' | EnquiryStatus>('all');
  const [customerName, setCustomerName] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');

  if (!brand) return null;

  const scoped = statusFilter === 'all' ? scopedAll : scopedAll.filter((e) => e.status === statusFilter);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!customerName.trim() || !contact.trim()) return;
    addEnquiry({
      brandId: brand.id,
      source: 'web_form',
      customerName,
      contact,
      message,
    });
    setCustomerName('');
    setContact('');
    setMessage('');
  }

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title="Enquiry Inbox & Speed-to-Lead Alerts"
        subtitle={`Captures Link-in-Bio, WhatsApp & web leads per brand. High-intent keywords (${brand.leadKeywords.join(', ')}) are flagged automatically.`}
        brandColor={brand.creative.primaryColor}
      />

      <form onSubmit={submit} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-4 text-xs">
        <h2 className="text-base font-extrabold text-slate-900">Log Manual / Test Enquiry — {brand.name}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <input
            required
            placeholder="Customer Name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
          />
          <input
            required
            placeholder="Phone / WhatsApp / Email"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
          />
        </div>
        <textarea
          rows={2}
          placeholder="Enquiry message (e.g. Need bridal wholesale price or Python batch fees)"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-2xl border border-stone-300 p-3.5 text-sm"
        />
        <button type="submit" className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800">
          <Plus className="h-4 w-4" /> Add Enquiry
        </button>
      </form>

      {/* Filter Tabs */}
      <div role="tablist" aria-label="Filter enquiries by status" className="flex flex-wrap gap-2">
        {(['all', 'new', 'contacted', 'converted', 'lost'] as const).map((st) => {
          const count = st === 'all' ? scopedAll.length : scopedAll.filter((e) => e.status === st).length;
          const active = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(st)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold capitalize transition ${
                active ? 'border-slate-900 bg-slate-900 text-white' : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              <span>{st}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${active ? 'bg-teal-400 text-slate-950' : 'bg-stone-100 text-slate-600'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="space-y-4">
        {scoped.map((enq) => {
          const enqBrand = visibleBrands.find((b) => b.id === enq.brandId);
          return (
            <div key={enq.id} className="rounded-3xl border border-stone-200 bg-white p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold text-slate-800">
                    {enqBrand?.name}
                  </span>
                  <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-bold uppercase text-sky-800">
                    {enq.source.replace(/_/g, ' ')}
                  </span>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${STATUS_BADGE[enq.status]}`}>
                    {enq.status}
                  </span>
                  {enq.matchedKeywords.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
                      <Flame className="h-3.5 w-3.5" /> High Intent: {enq.matchedKeywords.join(', ')}
                    </span>
                  )}
                </div>

                <select
                  aria-label={`Status for ${enq.customerName}`}
                  value={enq.status}
                  onChange={(e) => updateEnquiryStatus(enq.id, e.target.value as EnquiryStatus)}
                  className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold"
                >
                  <option value="new">New</option>
                  <option value="contacted">Contacted</option>
                  <option value="converted">Converted</option>
                  <option value="lost">Lost</option>
                </select>
              </div>

              <p className="text-base font-extrabold text-slate-900">
                {enq.customerName} <span className="text-sm font-semibold text-slate-500">· {enq.contact}</span>
              </p>
              <p className="rounded-2xl border border-stone-100 bg-stone-50/80 p-4 text-sm text-slate-700">{enq.message}</p>
            </div>
          );
        })}

        {scoped.length === 0 && (
          <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-12 text-center text-sm font-semibold text-slate-500">
            <Inbox className="mx-auto mb-2.5 h-7 w-7 text-slate-400" />
            No enquiries logged in this view yet.
          </div>
        )}
      </div>
    </div>
  );
}
