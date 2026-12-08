import { useState } from 'react';
import type { EnquiryStatus } from '@brand-studio/shared';
import { Flame, Inbox, Plus } from 'lucide-react';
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
  const scoped = activeBrand ? enquiries.filter((e) => e.brandId === activeBrand.id) : enquiries;

  const [customerName, setCustomerName] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');

  if (!brand) return null;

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
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Enquiry Inbox & Speed-to-Lead Alerts</h1>
        <p className="text-xs text-slate-500">
          Captures Link-in-Bio, WhatsApp & web leads per brand. High-intent keywords ({brand.leadKeywords.join(', ')}) are flagged automatically.
        </p>
      </div>

      <form onSubmit={submit} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 text-xs">
        <h2 className="text-sm font-extrabold text-slate-900">Log Manual / Test Enquiry — {brand.name}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            required
            placeholder="Customer Name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Phone / WhatsApp / Email"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
        </div>
        <textarea
          rows={2}
          placeholder="Enquiry message (e.g. Need bridal wholesale price or Python batch fees)"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-xl border border-stone-300 p-2.5 text-sm"
        />
        <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-bold text-white">
          <Plus className="h-3.5 w-3.5" /> Add Enquiry
        </button>
      </form>

      <div className="space-y-3">
        {scoped.map((enq) => {
          const enqBrand = visibleBrands.find((b) => b.id === enq.brandId);
          return (
            <div key={enq.id} className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-800">
                    {enqBrand?.name}
                  </span>
                  <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold uppercase text-sky-800">
                    {enq.source.replace(/_/g, ' ')}
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${STATUS_BADGE[enq.status]}`}>
                    {enq.status}
                  </span>
                  {enq.matchedKeywords.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                      <Flame className="h-3 w-3" /> High Intent: {enq.matchedKeywords.join(', ')}
                    </span>
                  )}
                </div>

                <select
                  aria-label={`Status for ${enq.customerName}`}
                  value={enq.status}
                  onChange={(e) => updateEnquiryStatus(enq.id, e.target.value as EnquiryStatus)}
                  className="rounded-xl border border-stone-300 bg-white px-2.5 py-1 text-xs font-bold"
                >
                  <option value="new">New</option>
                  <option value="contacted">Contacted</option>
                  <option value="converted">Converted</option>
                  <option value="lost">Lost</option>
                </select>
              </div>

              <p className="text-sm font-extrabold text-slate-900">
                {enq.customerName} <span className="text-xs font-semibold text-slate-500">· {enq.contact}</span>
              </p>
              <p className="rounded-xl bg-stone-50 p-3 text-xs text-slate-700">{enq.message}</p>
            </div>
          );
        })}

        {scoped.length === 0 && (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center text-xs font-semibold text-slate-500">
            <Inbox className="mx-auto mb-2 h-6 w-6 text-slate-400" />
            No enquiries logged for this brand yet.
          </div>
        )}
      </div>
    </div>
  );
}
