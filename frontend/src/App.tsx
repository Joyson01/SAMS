import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { PageSkeleton } from './components/ui/Skeleton';
import { AuthPage } from './components/auth/AuthPage';
import { clearAuthTokens, getAccessToken } from './services/api';
import { getCurrentUser, logout, type AuthUser } from './services/authApi';

const loadWorkspace = () => import('./AuthenticatedWorkspace');
const AuthenticatedWorkspace = React.lazy(loadWorkspace);

function initialTab(pathname: string) {
  const page = new URLSearchParams(window.location.search).get('page');
  if (page) return page;
  switch (pathname) {
    case '/anonymous-detection': return 'anonymous-detection';
    case '/recognition-test': return 'recognition-test';
    case '/mobile-enrollment': return 'enrollment';
    default: return 'dashboard';
  }
}

const Workspace: React.FC = () => {
  const pathname = window.location.pathname;
  const authBypass = import.meta.env.VITE_AUTH_BYPASS === 'true';

  const [activeTab, setActiveTab] = useState(() => initialTab(pathname));
  const [enrollingStudentId, setEnrollingStudentId] = useState<string | undefined>(new URLSearchParams(location.search).get("student_id") || undefined);
  const [userName, setUserName] = useState('');
  const [userId, setUserId] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [role, setRole] = useState('STUDENT');
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);

  const [sessionError, setSessionError] = useState(false);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  function signInUser(user: AuthUser) {
    setRole(user.role);
    setUserId(user.id);
    setUserName(user.full_name);
    setAvatarUrl(user.avatar_url ?? null);
    setIsAuthenticated(true);
  }

  useEffect(() => { const expired = () => { setIsAuthenticated(false); history.replaceState(null, '', '/login?expired=1'); }; window.addEventListener('auth-expired', expired); return () => window.removeEventListener('auth-expired', expired); }, []);

  useEffect(() => {
    let mounted = true;
    setSessionError(false);
    setIsAuthChecking(true);
    if (authBypass) clearAuthTokens();
    if (!authBypass && !getAccessToken()) {
      setIsAuthChecking(false);
      return () => { mounted = false; };
    }
    void loadWorkspace().catch(() => {});
    getCurrentUser()
      .then(user => { if (mounted) signInUser(user); })
      .catch(error => {
        if (!mounted) return;
        if (axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) clearAuthTokens();
        else setSessionError(true);
      })
      .finally(() => { if (mounted) setIsAuthChecking(false); });
    return () => { mounted = false; };
  }, [authBypass, sessionAttempt]);

  useEffect(() => {
    function restorePage() {
      setActiveTab(initialTab(window.location.pathname));
      setEnrollingStudentId(new URLSearchParams(location.search).get('student_id') || undefined);
    }
    window.addEventListener('popstate', restorePage);
    return () => window.removeEventListener('popstate', restorePage);
  }, []);

  if (isAuthChecking) {
    return <main className="mx-auto max-w-md px-4 py-12"><PageSkeleton label="Checking your session" rows={2} /></main>;
  }

  if (sessionError) {
    return <main className="grid min-h-screen place-content-center gap-4 bg-background p-6 text-text">
      <h1 className="text-xl font-semibold">Couldn’t check your session</h1>
      <p role="status" className="text-sm text-text-muted">Check your connection and try again.</p>
      <button type="button" className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground" onClick={() => setSessionAttempt(count => count + 1)}>Try again</button>
    </main>;
  }

  if (!isAuthenticated) {
    return <AuthPage onLogin={user => {
      signInUser(user);
      setActiveTab(initialTab(window.location.pathname));
    }} />;
  }

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      setIsAuthenticated(false);
      history.replaceState(null, '', '/login');
    }
  };

  return <AuthenticatedWorkspace
    role={role} userName={userName} userId={userId} avatarUrl={avatarUrl}
    activeTab={activeTab} enrollingStudentId={enrollingStudentId}
    setActiveTab={setActiveTab} setEnrollingStudentId={setEnrollingStudentId}
    handleLogout={handleLogout}
  />;
};

export const App: React.FC = () => (
  <React.Suspense fallback={<main className="mx-auto max-w-lg px-4 py-12"><PageSkeleton label="Loading workspace" /></main>}>
    <ErrorBoundary fallbackTitle="Application Error"><Workspace /></ErrorBoundary>
  </React.Suspense>
);

export default App;
