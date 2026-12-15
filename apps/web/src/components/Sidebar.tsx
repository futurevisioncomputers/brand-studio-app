import {
  CalendarDays,
  FileText,
  Hand,
  Home,
  Inbox,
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
  const { activeBrand, activeBrandRole, currentUser, posts, articles, enquiries, can } = useStudio();
  const role = activeBrandRole ?? currentUser.globalRole ?? null;
  const isPosterOnly = role === 'poster';

  const manualCount = posts.filter(
    (p) => p.status === 'manual_queue' && (!activeBrand || p.brandId === activeBrand.id),
  ).length;
  const pendingCount = posts.filter(
    (p) => p.status === 'pending' && (!activeBrand || p.brandId === activeBrand.id),
  ).length;
  const pendingArticlesCount = articles.filter(
    (a) => (a.status === 'proposed' || a.status === 'waiting_live') && (!activeBrand || a.brandId === activeBrand.id),
  ).length;
  const newEnqCount = enquiries.filter(
    (e) => e.status === 'new' && (!activeBrand || e.brandId === activeBrand.id),
  ).length;

  const canManageSettings =
    can('edit_brand_settings', activeBrand?.id) ||
    can('manage_connections', activeBrand?.id) ||
    can('manage_users');

  const canSeeCustomers =
    !isPosterOnly &&
    (can('propose_draft', activeBrand?.id) ||
      can('approve_schedule', activeBrand?.id) ||
      can('wa_view', activeBrand?.id) ||
      can('view_reports', activeBrand?.id));

  const groups: NavGroup[] = [
    {
      items: [
        { id: 'dashboard', label: 'Home', helpId: 'nav.home', icon: Home, visible: true },
      ],
    },
    {
      heading: 'CREATE & PUBLISH',
      items: [
        {
          id: 'composer',
          label: 'New post',
          helpId: 'nav.newPost',
          icon: PenSquare,
          visible: can('propose_draft', activeBrand?.id),
        },
        {
          id: 'calendar',
          label: 'Social Posts',
          helpId: 'nav.calendar',
          icon: CalendarDays,
          visible: true,
          badge: pendingCount,
        },
        {
          id: 'articles',
          label: 'Articles',
          helpId: 'nav.articles',
          icon: FileText,
          visible: !isPosterOnly && (can('propose_draft', activeBrand?.id) || can('publish_article', activeBrand?.id)),
          badge: pendingArticlesCount,
        },
        {
          id: 'poster',
          label: 'Post by hand',
          helpId: 'nav.postByHand',
          icon: Hand,
          visible: can('manual_post', activeBrand?.id),
          badge: manualCount,
        },
      ],
    },
    {
      heading: 'CUSTOMERS & RESULTS',
      items: [
        {
          id: 'customers',
          label: 'Leads & ROI',
          helpId: 'nav.customers',
          icon: Inbox,
          visible: canSeeCustomers,
          badge: newEnqCount,
        },
      ],
    },
    {
      heading: 'SETUP',
      items: [
        {
          id: 'settings',
          label: 'Accounts & Settings',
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
    <aside className="hidden w-72 shrink-0 border-r border-stone-200 bg-white p-6 lg:block">
      <nav aria-label="Brand Studio navigation" className="space-y-7">
        {groups.map((group, idx) => (
          <div key={group.heading ?? `group-${idx}`} className="space-y-2">
            {group.heading && (
              <p className="px-3 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                {group.heading}
              </p>
            )}
            <div className="space-y-1.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  activeTab === item.id ||
                  (item.id === 'calendar' && activeTab === 'festivals') ||
                  (item.id === 'customers' &&
                    (activeTab === 'enquiries' ||
                      activeTab === 'whatsapp' ||
                      activeTab === 'linkinbio' ||
                      activeTab === 'reports')) ||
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
