import {
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  CalendarHeart,
  ClipboardCheck,
  FileText,
  Inbox,
  LayoutDashboard,
  Link2,
  MousePointerClick,
  PenSquare,
  Users,
} from 'lucide-react';
import { useStudio, type NavTab } from '../context/StudioContext';

interface NavItem {
  id: NavTab;
  label: string;
  hint: string;
  icon: typeof LayoutDashboard;
  visible: boolean;
  badge?: number;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

export default function Sidebar() {
  const { activeTab, setActiveTab, activeBrand, posts, enquiries, can } = useStudio();
  const manualCount = posts.filter(
    (p) => p.status === 'manual_queue' && (!activeBrand || p.brandId === activeBrand.id),
  ).length;
  const pendingCount = posts.filter(
    (p) => p.status === 'pending' && (!activeBrand || p.brandId === activeBrand.id),
  ).length;
  const newEnqCount = enquiries.filter(
    (e) => e.status === 'new' && (!activeBrand || e.brandId === activeBrand.id),
  ).length;

  const groups: NavGroup[] = [
    {
      heading: 'Workspace',
      items: [
        { id: 'dashboard', label: 'Overview', hint: 'Health & quotas', icon: LayoutDashboard, visible: true },
        {
          id: 'calendar',
          label: 'Calendar & Queue',
          hint: 'Schedule & status',
          icon: CalendarDays,
          visible: true,
          badge: pendingCount,
        },
      ],
    },
    {
      heading: 'Create & Publish',
      items: [
        {
          id: 'composer',
          label: 'Propose Post',
          hint: 'Draft social content',
          icon: PenSquare,
          visible: can('propose_draft', activeBrand?.id),
        },
        {
          id: 'poster',
          label: 'Poster Manual Queue',
          hint: 'IG music & GBP',
          icon: ClipboardCheck,
          visible: can('manual_post', activeBrand?.id),
          badge: manualCount,
        },
        {
          id: 'articles',
          label: 'Articles Studio',
          hint: 'Long-form & SEO',
          icon: FileText,
          visible: true,
        },
      ],
    },
    {
      heading: 'Growth & Leads',
      items: [
        {
          id: 'enquiries',
          label: 'Enquiry Inbox',
          hint: 'WhatsApp & web leads',
          icon: Inbox,
          visible: can('propose_draft', activeBrand?.id) || can('approve_schedule', activeBrand?.id),
          badge: newEnqCount,
        },
        {
          id: 'linkinbio',
          label: 'Link-in-Bio & Links',
          hint: 'Mini-site & CTAs',
          icon: MousePointerClick,
          visible: true,
        },
        {
          id: 'festivals',
          label: 'Festivals & Catalog',
          hint: 'Seasons & Shopify',
          icon: CalendarHeart,
          visible: true,
        },
        {
          id: 'reports',
          label: 'ROI Reports',
          hint: 'Insights & PDFs',
          icon: BarChart3,
          visible: can('view_reports', activeBrand?.id),
        },
      ],
    },
    {
      heading: 'Studio Setup',
      items: [
        {
          id: 'accounts',
          label: 'Social Accounts',
          hint: 'Tokens & safe mode',
          icon: Link2,
          visible: can('manage_connections', activeBrand?.id),
        },
        {
          id: 'settings',
          label: 'Creative & Rulebook',
          hint: 'Style & guardrails',
          icon: BookOpenCheck,
          visible: can('edit_brand_settings', activeBrand?.id),
        },
        {
          id: 'team',
          label: 'Team & Roles',
          hint: 'Permissions',
          icon: Users,
          visible: can('manage_users'),
        },
      ],
    },
  ];

  return (
    <aside className="w-full shrink-0 border-b border-stone-200 bg-white p-4 lg:w-72 lg:border-b-0 lg:border-r lg:p-5">
      <nav aria-label="Brand Studio navigation" className="flex gap-3 overflow-x-auto lg:flex-col lg:gap-6">
        {groups.map((group) => {
          const visibleItems = group.items.filter((i) => i.visible);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.heading} className="flex shrink-0 items-center gap-1.5 lg:block lg:space-y-1.5">
              <p className="hidden px-3 text-[11px] font-extrabold uppercase tracking-wider text-slate-400 lg:block">
                {group.heading}
              </p>
              <div className="flex gap-1.5 lg:flex-col">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`group flex shrink-0 items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-all ${
                        active
                          ? 'bg-slate-900 text-white shadow-sm'
                          : 'text-slate-600 hover:bg-stone-100/90 hover:text-slate-950'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-300' : 'text-slate-500 group-hover:text-slate-800'}`} />
                        <span>
                          <span className="block text-[13px] font-bold leading-tight">{item.label}</span>
                          <span
                            className={`hidden text-[11px] leading-tight lg:block ${
                              active ? 'text-slate-300' : 'text-slate-400'
                            }`}
                          >
                            {item.hint}
                          </span>
                        </span>
                      </span>
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                            active ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
