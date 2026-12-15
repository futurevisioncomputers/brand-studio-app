import {
  BarChart3,
  CalendarDays,
  CalendarHeart,
  FileText,
  Hand,
  Home,
  Inbox,
  MessageCircle,
  MousePointerClick,
  PenSquare,
  Settings,
} from 'lucide-react';
import { useStudio, type NavTab } from '../context/StudioContext';
import type { HelpId } from '../help/helpText';
import { InfoTip } from './ui/InfoTip';

interface NavItem {
  id: NavTab;
  label: string;
  helpId: HelpId;
  icon: typeof Home;
  visible: boolean;
  badge?: number;
}

interface NavGroup {
  heading?: string;
  items: NavItem[];
}

export function useRoleNavItems() {
  const { activeBrand, activeBrandRole, currentUser, posts, enquiries, can } = useStudio();
  const role = activeBrandRole ?? currentUser.globalRole ?? null;
  const isPosterOnly = role === 'poster';
  const isBrandManager = role === 'brand_manager';

  const manualCount = posts.filter(
    (p) => p.status === 'manual_queue' && (!activeBrand || p.brandId === activeBrand.id),
  ).length;
  const pendingCount = posts.filter(
    (p) => p.status === 'pending' && (!activeBrand || p.brandId === activeBrand.id),
  ).length;
  const newEnqCount = enquiries.filter(
    (e) => e.status === 'new' && (!activeBrand || e.brandId === activeBrand.id),
  ).length;

  const canManageSettings =
    can('edit_brand_settings', activeBrand?.id) ||
    can('manage_connections', activeBrand?.id) ||
    can('manage_users');

  const groups: NavGroup[] = [
    {
      items: [
        { id: 'dashboard', label: 'Home', helpId: 'nav.home', icon: Home, visible: true },
      ],
    },
    {
      heading: 'CREATE',
      items: [
        {
          id: 'composer',
          label: 'New post',
          helpId: 'nav.newPost',
          icon: PenSquare,
          visible: can('propose_draft', activeBrand?.id),
        },
        {
          id: 'articles',
          label: 'Articles',
          helpId: 'nav.articles',
          icon: FileText,
          visible: !isPosterOnly && (can('propose_draft', activeBrand?.id) || can('publish_article', activeBrand?.id)),
        },
      ],
    },
    {
      heading: 'PLAN',
      items: [
        {
          id: 'calendar',
          label: 'Calendar',
          helpId: 'nav.calendar',
          icon: CalendarDays,
          visible: true,
          badge: pendingCount,
        },
        {
          id: 'poster',
          label: 'Post by hand',
          helpId: 'nav.postByHand',
          icon: Hand,
          visible: can('manual_post', activeBrand?.id),
          badge: manualCount,
        },
        {
          id: 'festivals',
          label: 'Festivals & products',
          helpId: 'nav.festivals',
          icon: CalendarHeart,
          visible: !isPosterOnly && !isBrandManager,
        },
      ],
    },
    {
      heading: 'GROW',
      items: [
        {
          id: 'enquiries',
          label: 'Enquiries',
          helpId: 'nav.enquiries',
          icon: Inbox,
          visible: !isPosterOnly && (can('propose_draft', activeBrand?.id) || can('approve_schedule', activeBrand?.id)),
          badge: newEnqCount,
        },
        {
          id: 'whatsapp',
          label: 'WhatsApp',
          helpId: 'nav.whatsapp',
          icon: MessageCircle,
          visible: !isPosterOnly && can('wa_view', activeBrand?.id),
        },
        {
          id: 'linkinbio',
          label: 'Bio page & links',
          helpId: 'nav.bioLinks',
          icon: MousePointerClick,
          visible: !isPosterOnly && !isBrandManager,
        },
        {
          id: 'reports',
          label: 'Results',
          helpId: 'nav.results',
          icon: BarChart3,
          visible: !isPosterOnly && !isBrandManager && can('view_reports', activeBrand?.id),
        },
      ],
    },
    {
      items: [
        {
          id: 'settings',
          label: 'Settings',
          helpId: 'nav.settings',
          icon: Settings,
          visible: canManageSettings,
        },
      ],
    },
  ];

  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.visible) }))
    .filter((g) => g.items.length > 0);
}

export default function Sidebar() {
  const { activeTab, setActiveTab, showHelpIcons } = useStudio();
  const groups = useRoleNavItems();

  return (
    <aside className="hidden w-68 shrink-0 border-r border-stone-200 bg-white p-5 lg:block">
      <nav aria-label="Brand Studio navigation" className="space-y-6">
        {groups.map((group, idx) => (
          <div key={group.heading ?? `group-${idx}`} className="space-y-1.5">
            {group.heading && (
              <p className="px-3 text-xs font-extrabold uppercase tracking-wider text-slate-400">
                {group.heading}
              </p>
            )}
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  activeTab === item.id ||
                  (item.id === 'settings' && (activeTab === 'accounts' || activeTab === 'team'));
                return (
                  <div key={item.id} className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`flex min-h-11 flex-1 items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-bold transition ${
                        active
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-stone-100 hover:text-slate-950'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-300' : 'text-slate-500'}`} />
                        <span>{item.label}</span>
                      </span>
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-black ${
                            active ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                    <InfoTip helpId={item.helpId} label={item.label} visible={showHelpIcons} />
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
}
