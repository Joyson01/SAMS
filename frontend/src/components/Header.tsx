import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronRight, LogOut, Menu, UserRound } from 'lucide-react';
import { pages } from '../layouts/navigation';
import { StudentNotifications } from './StudentNotifications';
import { ThemeToggle } from './ui/ThemeToggle';
import { StudentAvatar } from './ui/StudentAvatar';
import { ConfirmDialog } from './ui';

const campusTimezone = 'Asia/Kolkata';
const campusDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: campusTimezone, day: '2-digit', month: '2-digit', year: 'numeric',
});
const campusWeekday = new Intl.DateTimeFormat('en-GB', { timeZone: campusTimezone, weekday: 'short' });
const campusTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: campusTimezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

interface HeaderProps {
  userName?: string;
  avatarUrl?: string | null;
  role?: string;
  activeTab: string;
  openChat?: (peer: string) => void;
  onToggleMobileMenu?: () => void;
  onOpenProfile?: () => void;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  userName = "",
  avatarUrl,
  role = "",
  activeTab,
  openChat,
  onToggleMobileMenu,
  onOpenProfile,
  onLogout,
}) => {
  const profileMenu = useRef<HTMLDetailsElement>(null);
  const profileTrigger = useRef<HTMLElement>(null);
  const [showSignOut, setShowSignOut] = useState(false);
  useEffect(() => {
    function closeOnOutsideClick(event: PointerEvent) {
      const menu = profileMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && profileMenu.current?.open) {
        profileMenu.current.open = false;
        profileTrigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    function updateClock() {
      const now = new Date();
      setToday(now);
      timer = window.setTimeout(updateClock, 60_000 - now.getTime() % 60_000);
    }
    updateClock();
    return () => window.clearTimeout(timer);
  }, []);

  const dateAndTime = <time dateTime={today.toISOString()} className="tabular-nums">
    {campusWeekday.format(today)}, {campusDate.format(today)}
    <span className="whitespace-nowrap"> · {campusTime.format(today)}</span>
  </time>;
  const page = pages.find(item => item.id === activeTab);
  const pageTitle = page?.label || 'Workspace';
  useEffect(() => { document.title = pageTitle + ' · SAMS'; }, [pageTitle]);

  return (
    <header className="sams-glass sticky top-[var(--safe-top)] z-[45] flex min-h-16 items-center justify-between gap-2 border-b border-border px-3 text-text sm:gap-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        {onToggleMobileMenu && <button type="button" onClick={onToggleMobileMenu}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-text-muted hover:bg-surface-muted lg:hidden"
          aria-label="Open navigation"><Menu size={19} aria-hidden="true" /></button>}
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden shrink-0 text-sm text-text-muted sm:inline">{page?.group}</span>
            <ChevronRight size={14} className="hidden shrink-0 text-text-muted sm:block" aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere] text-sm font-semibold leading-snug tracking-tight sm:text-base">{pageTitle}</span>
          </div>
          <p className="mt-0.5 text-xs text-text-muted lg:hidden">{dateAndTime}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <div className="mr-2 hidden items-center gap-2 px-3 py-2 text-xs font-medium text-text-muted lg:flex">
          <CalendarDays size={15} aria-hidden="true" />{dateAndTime}
        </div>
        {role === 'STUDENT' && <StudentNotifications openChat={openChat} />}
        <ThemeToggle />
        {onOpenProfile || onLogout ? <details ref={profileMenu} className="relative ml-1">
          <summary ref={profileTrigger} aria-label={userName ? userName + ', profile menu' : 'Profile menu'} title="Profile menu"
            className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center gap-2 rounded-full border border-border bg-surface px-1.5 hover:bg-surface-muted sm:px-2 [&::-webkit-details-marker]:hidden">
            <StudentAvatar name={userName || 'Account'} avatarUrl={avatarUrl} />
            <span title={userName || 'Profile'} className="hidden max-w-32 truncate text-sm font-semibold sm:inline">{userName || 'Profile'}</span>
            <ChevronDown size={14} className="hidden text-text-muted sm:block" aria-hidden="true" />
          </summary>
          <div className="absolute end-0 top-full mt-2 w-56 rounded-xl border border-border sams-glass p-1.5 shadow-lg">
            {userName && <p className="truncate px-3 pb-1 pt-2 text-xs text-text-muted" title={userName}>
              Signed in as <span className="font-semibold text-text">{userName}</span>{role ? ' · ' + role.charAt(0) + role.slice(1).toLowerCase() : ''}</p>}
            {onOpenProfile && <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-surface-muted" onClick={() => {
              if (profileMenu.current) profileMenu.current.open = false;
              profileTrigger.current?.focus();
              onOpenProfile();
            }}><UserRound size={16} aria-hidden="true" /> My profile</button>}
            {onLogout && <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-danger hover:bg-surface-muted" onClick={() => {
              if (profileMenu.current) profileMenu.current.open = false;
              profileTrigger.current?.focus();
              setShowSignOut(true);
            }}><LogOut size={16} aria-hidden="true" /> Sign out</button>}
          </div>
        </details> : <div className="ml-1 flex items-center gap-2 border-l border-border pl-2">
          <UserRound size={18} className="text-text-muted" aria-hidden="true" />
          <span title={userName} className="hidden max-w-32 truncate text-sm font-medium xl:inline">{userName}</span>
        </div>}
      </div>
      <ConfirmDialog isOpen={showSignOut} onClose={() => setShowSignOut(false)} onConfirm={() => {
        setShowSignOut(false);
        onLogout?.();
      }} title="Sign out?" description={role === 'STUDENT' ? 'You can sign back in to access your student portal.' : 'You can sign back in at any time.'} confirmLabel="Sign out" />
    </header>
  );
};
