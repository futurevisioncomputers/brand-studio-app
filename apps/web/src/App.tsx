import { useState } from 'react';
import AddBrandModal from './components/AddBrandModal';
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
import ReportsPage from './pages/ReportsPage';
import SocialAccountsPage from './pages/SocialAccountsPage';
import TeamPage from './pages/TeamPage';

function StudioShell() {
  const { activeTab } = useStudio();
  const [addOpen, setAddOpen] = useState(false);

  return (
    <div className="min-h-screen bg-stone-50 text-slate-900">
      <TopBar onOpenAddBrand={() => setAddOpen(true)} />
      <div className="mx-auto flex max-w-7xl flex-col lg:flex-row">
        <Sidebar />
        <main className="flex-1 p-5 lg:p-7">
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

export default function App() {
  return (
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  );
}
