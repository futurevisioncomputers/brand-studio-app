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
  icon: typeof LayoutDashboard;
  visible: boolean;
  badge?: number;
}

export default function Sidebar() {
  const { activeTab, setActiveTab, activeBrand, posts, enquiries, can } = useStudio();
  const manualCount = posts.filter(
    (p) => p.status === 'manual_queue' && (!activeBrand || p.brandId === activeBrand.id),
  ).length;
  const newEnqCount = enquiries.filter(
    (e) => e.status === 'new' && (!activeBrand || e.brandId === activeBrand.id),
  ).length;

  const items: NavItem[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, visible: true },
    { id: 'calendar', label: 'Calendar & Queue', icon: CalendarDays, visible: true },
    {
      id: 'poster',
      label: 'Poster Manual Queue',
      icon: ClipboardCheck,
      visible: can('manual_post', activeBrand?.id),
      badge: manualCount,
    },
    { id: 'composer', label: 'Propose Post', icon: PenSquare, visible: can('propose_draft', activeBrand?.id) },
    {
      id: 'enquiries',
      label: 'Enquiry Inbox',
      icon: Inbox,
      visible: can('propose_draft', activeBrand?.id) || can('approve_schedule', activeBrand?.id),
      badge: newEnqCount,
    },
    { id: 'linkinbio', label: 'Link-in-Bio & Links', icon: MousePointerClick, visible: true },
    { id: 'festivals', label: 'Festivals & Catalog', icon: CalendarHeart, visible: true },
    { id: 'articles', label: 'Articles Studio', icon: FileText, visible: true },
    { id: 'reports', label: 'ROI Reports', icon: BarChart3, visible: can('view_reports', activeBrand?.id) },
    { id: 'accounts', label: 'Social Accounts', icon: Link2, visible: can('manage_connections', activeBrand?.id) },
    { id: 'settings', label: 'Creative & Rulebook', icon: BookOpenCheck, visible: can('edit_brand_settings', activeBrand?.id) },
    { id: 'team', label: 'Team & Roles', icon: Users, visible: can('manage_users') },
  ];

  return (
    <aside className="w-full shrink-0 border-b border-stone-200 bg-white p-3 lg:w-64 lg:border-b-0 lg:border-r lg:p-4">
      <nav aria-label="Brand Studio navigation" className="flex gap-1 overflow-x-auto lg:flex-col">
        {items
          .filter((item) => item.visible)
          .map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex shrink-0 items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-stone-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                      active ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
      </nav>
    </aside>
  );
}
