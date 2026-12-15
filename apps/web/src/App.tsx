import { useState } from 'react';
import AddBrandModal from './components/AddBrandModal';
import LoginScreen from './components/LoginScreen';
import MobileNavBar from './components/MobileNavBar';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import { ToastBanner } from './components/ui/StudioControls';
import { StudioProvider, useStudio } from './context/StudioContext';
import ArticlesPage from './pages/ArticlesPage';
import CalendarQueuePage from './pages/CalendarQueuePage';
import ComposerPage from './pages/ComposerPage';
import DashboardPage from './pages/DashboardPage';
import EnquiriesPage from './pages/EnquiriesPage';
import FestivalsCatalogPage from './pages/FestivalsCatalogPage';
import HelpPage from './pages/HelpPage';
import LinkInBioPage from './pages/LinkInBioPage';
import PosterQueuePage from './pages/PosterQueuePage';
import PublicBioPage, { extractPublicBioSlug } from './pages/PublicBioPage';
import ReportsPage from './pages/ReportsPage';
import SettingsPage from './pages/SettingsPage';
import WhatsAppPage from './pages/WhatsAppPage';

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
    toast,
    dismissToast,
  } = useStudio();
  const [addOpen, setAddOpen] = useState(false);

  if (authStatus === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#faf8f5] text-sm font-bold text-slate-600">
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
        <main className="min-w-0 flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-10 lg:pb-12 space-y-8">
          {cloudError && (
            <div className="flex items-center justify-between rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm font-semibold text-rose-800">
              <span>{cloudError}</span>
              <button type="button" onClick={clearCloudError} className="font-extrabold underline">
                Dismiss
              </button>
            </div>
          )}
          {firebaseReady && allBrands.length === 0 && can('manage_users') && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-teal-200 bg-teal-50 p-5 text-sm text-teal-950">
              <div>
                <p className="font-extrabold">Cloud workspace is ready — no brands yet</p>
                <p className="text-teal-800">
                  Load Future Vision, NerdIT, Akruti Sarees &amp; Shaurya Creation starter profiles or click Add brand.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void seedStarterWorkspace()}
                className="min-h-11 rounded-xl bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800"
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
          {activeTab === 'whatsapp' && <WhatsAppPage />}
          {activeTab === 'linkinbio' && <LinkInBioPage />}
          {activeTab === 'festivals' && <FestivalsCatalogPage />}
          {activeTab === 'articles' && <ArticlesPage />}
          {activeTab === 'reports' && <ReportsPage />}
          {(activeTab === 'settings' || activeTab === 'accounts' || activeTab === 'team') && <SettingsPage />}
          {activeTab === 'help' && <HelpPage />}
        </main>
      </div>
      <MobileNavBar />
      <ToastBanner toast={toast} onDismiss={dismissToast} />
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
