import { useState } from 'react';
import AddBrandModal from './components/AddBrandModal';
import LoginScreen from './components/LoginScreen';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import { StudioProvider, useStudio } from './context/StudioContext';
import ArticlesPage from './pages/ArticlesPage';
import BrandSettingsPage from './pages/BrandSettingsPage';
import CalendarQueuePage from './pages/CalendarQueuePage';
import ComposerPage from './pages/ComposerPage';
import DashboardPage from './pages/DashboardPage';
import EnquiriesPage from './pages/EnquiriesPage';
import FestivalsCatalogPage from './pages/FestivalsCatalogPage';
import LinkInBioPage from './pages/LinkInBioPage';
import PosterQueuePage from './pages/PosterQueuePage';
import PublicBioPage, { extractPublicBioSlug } from './pages/PublicBioPage';
import ReportsPage from './pages/ReportsPage';
import SocialAccountsPage from './pages/SocialAccountsPage';
import TeamPage from './pages/TeamPage';

function StudioShell() {
  const {
    activeTab,
    authStatus,
    cloudUserMeta,
    cloudError,
    clearCloudError,
    bootstrapFirstAdmin,
    signOutCloud,
    firebaseReady,
    allBrands,
    can,
    seedStarterWorkspace,
  } = useStudio();
  const [addOpen, setAddOpen] = useState(false);

  if (authStatus === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-xs font-bold text-slate-600">
        Connecting to Brand Studio Cloud…
      </div>
    );
  }

  if (
    authStatus === 'unauthenticated' ||
    authStatus === 'unverified' ||
    authStatus === 'unprovisioned' ||
    authStatus === 'disabled'
  ) {
    return (
      <LoginScreen
        mode={authStatus}
        email={cloudUserMeta.email}
        uid={cloudUserMeta.uid}
        statusMessage={cloudError ?? undefined}
        onBootstrapAdmin={authStatus === 'unprovisioned' ? bootstrapFirstAdmin : undefined}
        onSignOut={signOutCloud}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#faf8f5] text-slate-900">
      <TopBar onOpenAddBrand={() => setAddOpen(true)} />
      <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row">
        <Sidebar />
        <main className="flex-1 p-6 lg:p-10 space-y-8">
          {cloudError && (
            <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
              <span>{cloudError}</span>
              <button type="button" onClick={clearCloudError} className="font-extrabold underline">
                Dismiss
              </button>
            </div>
          )}
          {firebaseReady && allBrands.length === 0 && can('manage_users') && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50 p-4 text-xs text-teal-950">
              <div>
                <p className="font-extrabold">Cloud workspace is ready — no brands yet</p>
                <p className="text-teal-800">
                  Load Future Vision, NerdIT, Akruti Sarees & Shaurya Creation starter profiles or click Add Brand.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void seedStarterWorkspace()}
                className="rounded-xl bg-teal-700 px-3.5 py-2 font-bold text-white hover:bg-teal-800"
              >
                Seed Starter Brands
              </button>
            </div>
          )}
          {activeTab === 'dashboard' && <DashboardPage />}
          {activeTab === 'calendar' && <CalendarQueuePage />}
          {activeTab === 'poster' && <PosterQueuePage />}
          {activeTab === 'composer' && <ComposerPage />}
          {activeTab === 'enquiries' && <EnquiriesPage />}
          {activeTab === 'linkinbio' && <LinkInBioPage />}
          {activeTab === 'festivals' && <FestivalsCatalogPage />}
          {activeTab === 'articles' && <ArticlesPage />}
          {activeTab === 'reports' && <ReportsPage />}
          {activeTab === 'accounts' && <SocialAccountsPage />}
          {activeTab === 'settings' && <BrandSettingsPage />}
          {activeTab === 'team' && <TeamPage />}
        </main>
      </div>
      <AddBrandModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

export default function App({ initialPathname, initialSearch }: { initialPathname?: string; initialSearch?: string } = {}) {
  const path = initialPathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const search = initialSearch ?? (typeof window !== 'undefined' ? window.location.search : '');
  const publicBioSlug = extractPublicBioSlug(path, search);
  if (publicBioSlug) {
    return <PublicBioPage slug={publicBioSlug} />;
  }

  return (
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  );
}
