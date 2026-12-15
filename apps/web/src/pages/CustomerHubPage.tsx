import { BarChart3, Inbox, MessageCircle, MousePointerClick } from 'lucide-react';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { InfoTip } from '../components/ui/InfoTip';
import { useStudio, type CustomerSection } from '../context/StudioContext';
import type { HelpId } from '../help/helpText';
import EnquiriesPage from './EnquiriesPage';
import LinkInBioPage from './LinkInBioPage';
import ReportsPage from './ReportsPage';
import WhatsAppPage from './WhatsAppPage';

export default function CustomerHubPage() {
  const {
    visibleBrands,
    activeBrand,
    activeTab,
    customerSection,
    setCustomerSection,
    setActiveTab,
    enquiries,
    can,
    showHelpIcons,
  } = useStudio();

  const brand = activeBrand ?? visibleBrands[0];
  const newEnqCount = enquiries.filter(
    (e) => e.status === 'new' && (!activeBrand || e.brandId === activeBrand.id),
  ).length;

  const currentSection: CustomerSection =
    activeTab === 'whatsapp'
      ? 'whatsapp'
      : activeTab === 'linkinbio'
        ? 'linkinbio'
        : activeTab === 'reports'
          ? 'reports'
          : activeTab === 'enquiries'
            ? 'enquiries'
            : customerSection;

  const tabs: {
    id: CustomerSection;
    label: string;
    hint: string;
    helpId: HelpId;
    icon: typeof Inbox;
    badge?: number;
    visible: boolean;
  }[] = [
    {
      id: 'enquiries',
      label: 'Enquiries',
      hint: 'Customer leads',
      helpId: 'nav.enquiries',
      icon: Inbox,
      badge: newEnqCount,
      visible: can('propose_draft', activeBrand?.id) || can('approve_schedule', activeBrand?.id),
    },
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      hint: 'Chats & follow-up',
      helpId: 'nav.whatsapp',
      icon: MessageCircle,
      visible: can('wa_view', activeBrand?.id),
    },
    {
      id: 'linkinbio',
      label: 'Bio & Links',
      hint: 'Mini-site & short URLs',
      helpId: 'nav.bioLinks',
      icon: MousePointerClick,
      visible: can('propose_draft', activeBrand?.id) || can('edit_brand_settings', activeBrand?.id),
    },
    {
      id: 'reports',
      label: 'Results',
      hint: 'Views, clicks & PDFs',
      helpId: 'nav.results',
      icon: BarChart3,
      visible: can('view_reports', activeBrand?.id),
    },
  ];

  const visibleTabs = tabs.filter((t) => t.visible);
  const resolved = visibleTabs.some((t) => t.id === currentSection)
    ? currentSection
    : visibleTabs[0]?.id ?? 'enquiries';

  function selectTab(next: CustomerSection) {
    setCustomerSection(next);
    setActiveTab(next);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-5">
        <div className="flex items-center gap-3.5">
          {brand && <BrandAvatar brand={brand} size="lg" />}
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Leads &amp; Results</h1>
              <InfoTip helpId="nav.customers" label="Leads & Results" visible={showHelpIcons} />
            </div>
            <p className="mt-0.5 text-sm text-slate-600">
              Reply to enquiries, check WhatsApp chats, update your bio link, and view monthly results.
            </p>
          </div>
        </div>
      </div>

      {/* Spacious 4-card segmented selector */}
      <div role="tablist" aria-label="Customer & results sections" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = resolved === t.id;
          return (
            <div
              key={t.id}
              className={`flex items-center justify-between gap-2 rounded-2xl border p-3.5 transition ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(t.id)}
                className="flex flex-1 items-center gap-3 text-left"
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    active ? 'bg-teal-500 text-slate-950' : 'bg-stone-100 text-slate-600'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-extrabold">
                    <span>{t.label}</span>
                    {typeof t.badge === 'number' && t.badge > 0 && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                          active ? 'bg-amber-300 text-slate-950' : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </span>
                  <span className={`block text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>{t.hint}</span>
                </span>
              </button>
              <InfoTip helpId={t.helpId} label={t.label} visible={showHelpIcons} />
            </div>
          );
        })}
      </div>

      {resolved === 'enquiries' && <EnquiriesPage />}
      {resolved === 'whatsapp' && <WhatsAppPage />}
      {resolved === 'linkinbio' && <LinkInBioPage />}
      {resolved === 'reports' && <ReportsPage />}
    </div>
  );
}
