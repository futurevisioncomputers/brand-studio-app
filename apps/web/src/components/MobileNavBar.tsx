import { useState } from 'react';
import { CalendarDays, Hand, HelpCircle, Home, Inbox, Menu, Plus, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';
import { useRoleNavItems } from './Sidebar';

export default function MobileNavBar() {
  const { activeTab, setActiveTab, activeBrand, can } = useStudio();
  const [moreOpen, setMoreOpen] = useState(false);
  const groups = useRoleNavItems();

  const canCompose = can('propose_draft', activeBrand?.id);
  const canPostByHand = can('manual_post', activeBrand?.id);

  return (
    <>
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-stone-200 bg-white/95 px-2 backdrop-blur lg:hidden"
      >
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 text-xs font-bold ${
            activeTab === 'dashboard' ? 'text-teal-800' : 'text-slate-500'
          }`}
        >
          <Home className="h-5 w-5" />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('calendar')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 text-xs font-bold ${
            activeTab === 'calendar' || activeTab === 'festivals' ? 'text-teal-800' : 'text-slate-500'
          }`}
        >
          <CalendarDays className="h-5 w-5" />
          <span>Posts</span>
        </button>

        {canCompose ? (
          <button
            type="button"
            onClick={() => setActiveTab('composer')}
            aria-label="New post"
            className="flex h-11 items-center gap-1 rounded-full bg-teal-700 px-4 text-xs font-extrabold text-white shadow-md"
          >
            <Plus className="h-4 w-4" />
            <span>New post</span>
          </button>
        ) : canPostByHand ? (
          <button
            type="button"
            onClick={() => setActiveTab('poster')}
            aria-label="Post by hand"
            className="flex h-11 items-center gap-1 rounded-full bg-indigo-700 px-4 text-xs font-extrabold text-white shadow-md"
          >
            <Hand className="h-4 w-4" />
            <span>By hand</span>
          </button>
        ) : null}

        {can('propose_draft', activeBrand?.id) || can('approve_schedule', activeBrand?.id) ? (
          <button
            type="button"
            onClick={() => setActiveTab('customers')}
            className={`flex flex-col items-center gap-0.5 px-2 py-1 text-xs font-bold ${
              activeTab === 'customers' ||
              activeTab === 'enquiries' ||
              activeTab === 'whatsapp' ||
              activeTab === 'linkinbio' ||
              activeTab === 'reports'
                ? 'text-teal-800'
                : 'text-slate-500'
            }`}
          >
            <Inbox className="h-5 w-5" />
            <span>Leads</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setActiveTab('help')}
            className={`flex flex-col items-center gap-0.5 px-2 py-1 text-xs font-bold ${
              activeTab === 'help' ? 'text-teal-800' : 'text-slate-500'
            }`}
          >
            <HelpCircle className="h-5 w-5" />
            <span>Help</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center gap-0.5 px-2 py-1 text-xs font-bold text-slate-600"
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/45 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="All studio pages"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="studio-animate-in max-h-[80vh] overflow-y-auto rounded-t-3xl bg-white p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900">All pages</h2>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMoreOpen(false)}
                className="rounded-xl bg-stone-100 p-2 text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {groups.map((group, idx) => (
              <div key={group.heading ?? `m-${idx}`} className="space-y-2">
                {group.heading && (
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                    {group.heading}
                  </p>
                )}
                <div className="grid grid-cols-1 gap-2">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMoreOpen(false);
                        }}
                        className={`flex min-h-12 items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm font-bold ${
                          activeTab === item.id
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-stone-200 bg-stone-50/70 text-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <Icon className="h-4 w-4" />
                          <span>{item.label}</span>
                        </span>
                        {typeof item.badge === 'number' && item.badge > 0 && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-black text-amber-900">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
