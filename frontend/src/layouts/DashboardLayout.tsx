import React, { useState } from 'react';
import { Sidebar } from '../components/Sidebar';
import './shell.css';
import { pages } from './navigation';
import { Header } from '../components/Header';
import { PageSkeleton } from '../components/ui/Skeleton';


interface DashboardLayoutProps {
  children: React.ReactNode;
  role?: string;
  userName?: string;
  avatarUrl?: string | null;
  onLogout?: () => void;
  activeTab: string;
  openChat?: (peer: string) => void;
  setActiveTab: (tab: string) => void;
}

const profilePage: Record<string, string> = { STUDENT: 'student-profile', FACULTY: 'teacher-profile' };

const studentShortcuts = ['student-overview', 'my-timetable', 'my-attendance', 'messages']
  .map(id => pages.find(page => page.id === id)!);

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  children,
  role,
  userName,
  avatarUrl,
  onLogout,
  activeTab,
  setActiveTab,
  openChat,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Live attendance uses a broader container to prioritize the camera + roster split
  const student = role === 'STUDENT';
  const isLiveView = activeTab === 'live';
  const isChat = activeTab === 'messages';
  const activeShortcut = studentShortcuts.findIndex(({ id }) => id === activeTab);

  return (
    <div className={`sams-workspace flex min-h-screen bg-background text-text font-sans ${student ? 'student-shell' : ''} ${isChat ? 'workspace-chat-active' : ''}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-xl focus:bg-primary focus:p-3 focus:text-primary-foreground">Skip to content</a>
      {/* Sidebar (Desktop persistent + Mobile overlay drawer) */}
      <Sidebar
        role={role}
        userName={userName}
        avatarUrl={avatarUrl}
        onLogout={onLogout}
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setActiveTab(tab);
          setMobileMenuOpen(false);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          userName={userName}
          avatarUrl={avatarUrl}
          role={role}
          activeTab={activeTab}
          openChat={openChat}
          onLogout={onLogout}
          onOpenProfile={profilePage[role ?? ''] ? () => setActiveTab(profilePage[role ?? '']) : undefined}
          onToggleMobileMenu={() => setMobileMenuOpen(!mobileMenuOpen)}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 w-full mx-auto ${isChat ? 'workspace-chat' : ''} ${
            isLiveView
              ? 'p-4 sm:p-6 max-w-[var(--shell-live)]'
              : student ? `${activeTab === 'student-overview' ? 'max-w-[86rem]' : 'max-w-[var(--shell-student)]'} px-4 pt-5 pb-24 sm:px-6 md:pt-8 lg:pb-8`
              : 'p-4 sm:p-6 md:p-8 max-w-[var(--shell-content)]'
          }`}
        >
          <React.Suspense fallback={<PageSkeleton label="Loading page" />}><div key={activeTab} className="route-enter">{children}</div></React.Suspense>
        </main>
        {student && <nav aria-label="Student shortcuts" className="sams-glass student-dock lg:hidden" data-active={activeShortcut >= 0 || undefined}
          style={{ '--dock-index': Math.max(0, activeShortcut) } as React.CSSProperties}>
          {studentShortcuts.map(({id, label, icon: Icon}) => <button
            key={id} type="button" className="ui-press" aria-current={activeTab === id ? 'page' : undefined}
            onClick={() => { setActiveTab(id); setMobileMenuOpen(false); }}>
            <Icon aria-hidden="true" size={20} />
            <span>{label}</span>
          </button>)}
        </nav>}
      </div>
    </div>
  );
};
