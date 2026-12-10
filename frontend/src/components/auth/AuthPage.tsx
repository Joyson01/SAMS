import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import studyCat from '../../assets/study-cat.webp';
import { login, register, bootstrapAdmin, type AuthUser } from '../../services/authApi';
import { formatApiErrorMessage } from '../../utils/apiError';
import { Button, Input, ThemeToggle } from '../ui';

type Mode = 'login' | 'register' | 'setup';
const initialForm = { username: '', email: '', full_name: '', password: '', bootstrap_token: '' };
type Field = keyof typeof initialForm;
const labels = { username: 'Username', email: 'Email address', full_name: 'Full name', password: 'Password', bootstrap_token: 'Bootstrap token' };
const titles = { login: 'Sign in', register: 'Create your account', setup: 'Set up the first administrator' };

export function AuthPage({ onLogin }: { onLogin: (user: AuthUser) => void }) {
  const [mode] = useState<Mode>(location.pathname === '/setup' ? 'setup' : location.pathname === '/register' ? 'register' : 'login');
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState(new URLSearchParams(location.search).has('expired') ? 'Your session expired. Please sign in again.' : '');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [showPassword, setShowPassword] = useState(false);
  const creating = mode !== 'login';
  const fields: Field[] = creating ? ['username', 'full_name', 'email', 'password'] : ['username', 'password'];
  if (mode === 'setup') fields.push('bootstrap_token');
  useEffect(() => {
    if (location.pathname === '/student-login') history.replaceState(history.state, '', `/login${location.search}${location.hash}`);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      if (mode === 'register') await register(form);
      if (mode === 'setup') await bootstrapAdmin(form);
      const user = await login(form.username.trim(), form.password);
      onLogin(user);
      if (['/register', '/setup', '/login', '/student-login'].includes(location.pathname)) {
        history.replaceState(null, '', '/');
      }
    } catch (cause) {
      setError(formatApiErrorMessage(cause, creating ? 'Unable to create the account.' : 'Unable to sign in.'));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <main className={`auth-screen flex min-h-screen flex-col bg-background text-text ${creating ? '' : 'auth-sign-in'}`}>
    <header className="sams-glass flex items-center justify-between border-b border-border px-5 py-3 sm:px-10">
      <div className="flex items-center gap-2.5">
        <img src="/sams-mark.png?v=3" alt="" width="40" height="40" className="h-10 w-10 rounded-xl"/>
        <span className="text-lg font-semibold tracking-tight">SAMS</span>
      </div>
      <ThemeToggle/>
    </header>
    <div className={`mx-auto grid w-full flex-1 items-center px-4 py-8 sm:px-8 sm:py-14 lg:grid-cols-2 ${creating ? 'max-w-5xl gap-8 lg:gap-20' : 'max-w-[80rem] content-center gap-5 lg:gap-14 xl:gap-24'}`}>
      <aside className={`min-w-0 lg:block lg:px-4 ${creating ? 'hidden' : 'flex flex-col items-center gap-3 text-center lg:text-start'}`}>
        {creating ? (
          <img src="/assets/student-avatars/cat.webp" loading="lazy" decoding="async" alt="" width="120" height="120" className="mb-8 h-[7.5rem] w-[7.5rem] rounded-3xl object-contain"/>
        ) : (
          <img src={studyCat} decoding="async" alt="Tabby cat holding a pen over an open notebook" width="399" height="501" className="aspect-square w-36 rounded-2xl border border-border object-cover object-top shadow-card sm:w-52 lg:mb-6 lg:w-64 xl:w-72 2xl:w-80"/>
        )}
        <div>
          <p className="auth-display max-lg:!text-2xl">College attendance portal</p>
          <p className={`mt-4 hidden leading-relaxed text-text-muted lg:block ${creating ? 'max-w-xs text-sm' : 'max-w-sm text-base xl:text-lg'}`}>Access your attendance records and classroom tools with your college account.</p>
        </div>
      </aside>
      <section className={`sams-glass-panel mx-auto w-full rounded-3xl border border-border p-5 sm:p-9 ${creating ? 'max-w-lg' : 'max-w-lg lg:max-w-[35rem] lg:p-11 xl:p-12'}`}>
        <h1 className={`text-3xl font-semibold tracking-tight ${creating ? '' : 'lg:text-4xl xl:text-5xl'}`}>{titles[mode]}</h1>
        <p className={`mb-7 mt-2 text-sm leading-6 text-text-muted ${creating ? '' : 'lg:mb-8 lg:text-base'}`}>{mode === 'login' ? 'Enter your college account details to continue.' : mode === 'setup' ? 'Production setup requires a bootstrap token.' : 'Enter your details to register a student account.'}</p>
        <form onSubmit={submit} className={`space-y-4 ${creating ? '' : 'lg:space-y-5 lg:[&_label]:text-base lg:[&_p]:text-sm'}`}>
          {fields.map(key => {
            const password = key === 'password';
            const token = key === 'bootstrap_token';
            const autoComplete = password ? (creating ? 'new-password' : 'current-password') : token ? 'off' : key === 'full_name' ? 'name' : key;
            return <div key={key} className="relative">
              <Input id={`auth-${key}`} name={key} label={key === 'username' && !creating ? 'Username, Teacher ID or email' : labels[key]}
                type={password ? (showPassword ? 'text' : 'password') : token ? 'password' : key === 'email' ? 'email' : 'text'}
                className={creating ? '' : 'lg:!text-lg'} required={!token} autoComplete={autoComplete}
                placeholder={creating ? undefined : password ? '••••' : 'e.g. 124name0000'}
                minLength={creating ? ({ username: 3, full_name: 2, password: 8 } as Partial<Record<Field, number>>)[key] : undefined}
                maxLength={creating ? ({ username: 64, full_name: 128, password: 128 } as Partial<Record<Field, number>>)[key] : undefined}
                helperText={password ? (creating ? 'Use at least 8 characters, including a letter and a digit.' : 'Use your current college account password.') : undefined}
                disabled={busy} value={form[key]} onChange={event => {
                  const value = event.target.value;
                  if (password && creating) {
                    const message = new TextEncoder().encode(value).length > 72 ? 'Use a password of 72 UTF-8 bytes or fewer.' :
                      value && (!/\p{L}/u.test(value) || !/\p{Nd}/u.test(value)) ? 'Include a letter and a digit.' : '';
                    event.target.setCustomValidity(message);
                  }
                  setForm(previous => ({ ...previous, [key]: value }));
                }}
                rightIcon={password && <button type="button" className="grid h-11 w-11 place-items-center rounded-md text-text-muted" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button>}
              />
            </div>;
          })}
          {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
          <Button type="submit" loading={busy} className={`w-full !rounded-full ${creating ? '' : 'lg:!text-base'}`}>{busy ? 'Please wait…' : <span className="inline-flex items-center gap-2">{creating ? 'Create account' : 'Sign in'}<ArrowRight size={16}/></span>}</Button>
        </form>
        {creating && <a href="/login" className="mt-5 inline-flex min-h-11 items-center text-sm font-medium text-primary underline">Back to sign in</a>}
      </section>
    </div>
  </main>;
}
