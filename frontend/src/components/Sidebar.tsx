import mascotIcon from '../assets/atted-icon.png';
import { useEffect, useState } from 'react';
import { LogOut, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { Avatar, ConfirmDialog, IconButton } from './ui';
import { useDialog } from './ui/useDialog';
import { accentNavigation, pages } from '../layouts/navigation';

interface SidebarProps {
  role?: string;
  userName?: string;
  onLogout?: () => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({ role = '', userName = '', onLogout, activeTab, setActiveTab, mobileOpen = false, onCloseMobile }: SidebarProps) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('atendel.sidebar.compact') === 'true'; } catch { return false; }
  });
  const [signOut, setSignOut] = useState(false);
  const [query, setQuery] = useState('');
  const mobileRef = useDialog(mobileOpen, () => onCloseMobile?.());
  useEffect(() => {
    if (!mobileOpen) return;
    const media = window.matchMedia('(min-width: 1024px)');
    const closeAtDesktop = () => { if (media.matches) onCloseMobile?.(); };
    media.addEventListener('change', closeAtDesktop);
    return () => media.removeEventListener('change', closeAtDesktop);
  }, [mobileOpen, onCloseMobile]);

  function toggleCompact() {
    setCollapsed(!collapsed);
    try { localStorage.setItem('atendel.sidebar.compact', String(!collapsed)); } catch { /* Storage is optional. */ }
  }

  function content(compact: boolean, mobile: boolean) {
    const rolePages = pages.filter(page => page.roles.includes(role));
    const visible = rolePages.filter(page => compact || (page.group + ' ' + page.label).toLowerCase().includes(query.trim().toLowerCase()));
    const groups = [...new Set(visible.map(page => page.group))];
    return <>
      <div className="shell-brand flex h-16 shrink-0 items-center gap-2.5 border-b border-border px-4">
        <img src={mascotIcon} alt={compact ? 'SAMS' : ''} width="36" height="36" className="h-9 w-9 shrink-0" />
        {!compact && <span className="min-w-0 flex-1 text-lg font-semibold tracking-tight">SAMS</span>}
        {mobile && <IconButton label="Close sidebar" onClick={onCloseMobile}><X size={18}/></IconButton>}
      </div>
      {!compact && rolePages.length > 5 && <label className="relative mx-3 mt-4 block">
        <span className="sr-only">Find a page</span>
        <Search size={16} className="pointer-events-none absolute left-3 top-3.5 text-text-muted" aria-hidden="true"/>
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a page" className="min-h-11 w-full rounded-lg border border-border bg-surface pl-9 pr-2 text-sm"/>
      </label>}
      <nav aria-label={role === 'STUDENT' ? 'Student navigation' : 'Main navigation'} className="sidebar-nav flex-1 overflow-y-auto px-2.5 py-3">
        {!visible.length && <p role="status" className="px-3 py-3 text-sm text-text-muted">No matching pages.</p>}
        {groups.map(group => <div key={group} className="shell-nav-group">
          {!compact && <p className="mb-1 px-3 text-xs font-semibold text-text-muted">{group}</p>}
          {visible.filter(page => page.group === group).map(({id, label, icon: Icon}) =>
            <button type="button" key={id} aria-label={label} title={compact ? label : undefined} aria-current={activeTab === id ? 'page' : undefined}
              className={'shell-nav-item' + (compact ? ' is-compact' : '')}
              onClick={event => { if (id !== activeTab && !mobile) accentNavigation(event.currentTarget); setQuery(''); setActiveTab(id); }}>
              <Icon size={17} aria-hidden="true"/>{!compact && <span>{label}</span>}
            </button>)}
        </div>)}
      </nav>
      <div className="shrink-0 border-t border-border px-3 py-2">
        <div className="flex items-center justify-center gap-2">
          {!compact && <><Avatar name={userName}/><div className="min-w-0 flex-1">
            <p title={userName} className="truncate text-sm font-semibold">{userName}</p>
            <p className="text-xs text-text-muted">{role === 'HOD' ? 'Head of department' : role.charAt(0) + role.slice(1).toLowerCase()}</p>
          </div></>}
          <IconButton label="Sign out" onClick={() => { if (mobile) onCloseMobile?.(); setSignOut(true); }}><LogOut size={17}/></IconButton>
        </div>
        {!mobile && <button type="button" className="flex w-full items-center justify-center gap-2 rounded-lg text-xs text-text-muted hover:bg-surface-muted"
          title={compact ? 'Expand sidebar' : undefined} aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!compact} onClick={toggleCompact}>
          {compact ? <PanelLeftOpen size={17}/> : <><PanelLeftClose size={17}/>Collapse sidebar</>}
        </button>}
      </div>
    </>;
  }

  return <>
    <aside className={'shell-sidebar sticky top-0 hidden shrink-0 flex-col border-r border-border lg:flex' + (collapsed ? ' is-compact' : '')}>{content(collapsed, false)}</aside>
    {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden">
      <div className="absolute inset-0 bg-scrim/50" onClick={onCloseMobile}/>
      <div ref={mobileRef} role="dialog" aria-modal="true" aria-label="Navigation" tabIndex={-1}
        className="shell-drawer relative mt-[var(--safe-top)] ms-[var(--safe-start)] flex h-[calc(100%-var(--safe-top)-var(--safe-bottom))] w-[min(310px,90vw)] flex-col bg-surface shadow-xl">{content(false, true)}</div>
    </div>}
    <ConfirmDialog isOpen={signOut} onClose={() => setSignOut(false)} onConfirm={() => { setSignOut(false); onLogout?.(); }} title="Sign out?" description="You can sign back in to continue managing attendance." confirmLabel="Sign out"/>
  </>;
}
