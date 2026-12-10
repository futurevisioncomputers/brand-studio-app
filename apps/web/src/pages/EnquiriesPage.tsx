import { useState } from 'react';
import type { EnquiryStatus } from '@brand-studio/shared';
import { Flame, Inbox, Plus } from 'lucide-react';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { InfoTip } from '../components/ui/InfoTip';
import { EmptyStateCard, Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

const STATUS_BADGE: Record<EnquiryStatus, string> = {
  new: 'bg-rose-50 text-rose-800 border-rose-200',
  contacted: 'bg-amber-50 text-amber-800 border-amber-200',
  converted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  lost: 'bg-stone-100 text-slate-600 border-stone-200',
};

export default function EnquiriesPage() {
  const { visibleBrands, activeBrand, enquiries, addEnquiry, updateEnquiryStatus, showHelpIcons, showToast } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const scopedAll = activeBrand ? enquiries.filter((e) => e.brandId === activeBrand.id) : enquiries;

  const [statusFilter, setStatusFilter] = useState<'all' | EnquiryStatus>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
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
    showToast({ message: `Added enquiry from ${customerName.trim()}.` });
    setCustomerName('');
    setContact('');
    setMessage('');
    setDrawerOpen(false);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          <BrandAvatar brand={brand} size="lg" />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Enquiries</h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Customer leads from your bio page and web forms. High-intent words ({brand.leadKeywords.join(', ')}) are highlighted.
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Add enquiry by hand
          </button>
          <InfoTip helpId="enquiries.add" label="Add enquiry" visible={showHelpIcons} />
        </span>
      </div>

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
              className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold capitalize transition ${
                active ? 'border-slate-900 bg-slate-900 text-white' : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              <span>{st}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${active ? 'bg-teal-400 text-slate-950' : 'bg-stone-100 text-slate-600'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* List First */}
      <div className="space-y-4">
        {scoped.map((enq) => {
          const enqBrand = visibleBrands.find((b) => b.id === enq.brandId);
          return (
            <div key={enq.id} className="rounded-3xl border border-stone-200 bg-white p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {enqBrand && <BrandAvatar brand={enqBrand} size="sm" />}
                  {enqBrand && <span className="text-xs font-extrabold text-slate-700">{enqBrand.name}</span>}
                  <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-bold capitalize text-sky-800">
                    {enq.source.replace(/_/g, ' ')}
                  </span>
                  <span className={`rounded-full border px-3 py-1 text-xs font-bold capitalize ${STATUS_BADGE[enq.status]}`}>
                    {enq.status}
                  </span>
                  {enq.matchedKeywords.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
                      <Flame className="h-3.5 w-3.5" /> High Intent: {enq.matchedKeywords.join(', ')}
                    </span>
                  )}
                </div>

                <span className="inline-flex items-center gap-1">
                  <select
                    aria-label={`Status for ${enq.customerName}`}
                    value={enq.status}
                    onChange={(e) => {
                      updateEnquiryStatus(enq.id, e.target.value as EnquiryStatus);
                      showToast({ message: `Updated ${enq.customerName} to ${e.target.value}.` });
                    }}
                    className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold"
                  >
                    <option value="new">New</option>
                    <option value="contacted">Contacted</option>
                    <option value="converted">Converted</option>
                    <option value="lost">Lost</option>
                  </select>
                  <InfoTip helpId="enquiries.status" label="Enquiry lead stage" visible={showHelpIcons} />
                </span>
              </div>

              <p className="text-base font-extrabold text-slate-900">
                {enq.customerName} <span className="text-sm font-semibold text-slate-500">· {enq.contact}</span>
              </p>
              <p className="rounded-2xl border border-stone-100 bg-stone-50/80 p-4 text-sm text-slate-700">{enq.message}</p>
            </div>
          );
        })}

        {scoped.length === 0 && (
          <EmptyStateCard
            icon={<Inbox className="h-6 w-6" />}
            title="No enquiries here yet"
            description="Customer leads sent from your public bio page or logged manually will appear here."
            actionLabel="Add enquiry by hand"
            onAction={() => setDrawerOpen(true)}
          />
        )}
      </div>

      {/* Add Enquiry Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        title={`Add enquiry — ${brand.name}`}
        subtitle="Log a phone call, walk-in, or manual lead into the inbox."
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={submit} className="space-y-5">
          <Field label="Customer name" helpId="enquiries.customerName" showHelpIcons={showHelpIcons}>
            <input
              required
              placeholder={HELP_TEXT['enquiries.customerName'].placeholder}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field label="Phone, WhatsApp, or email" helpId="enquiries.contact" showHelpIcons={showHelpIcons}>
            <input
              required
              placeholder={HELP_TEXT['enquiries.contact'].placeholder}
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field label="Enquiry message" helpId="enquiries.message" showHelpIcons={showHelpIcons}>
            <textarea
              rows={4}
              placeholder={HELP_TEXT['enquiries.message'].placeholder}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-2xl border border-stone-300 p-3.5"
            />
          </Field>

          <button
            type="submit"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Save enquiry
          </button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
