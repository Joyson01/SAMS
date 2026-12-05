import { PeriodDetails } from '../timetable/StudentTimetable';
import { formatCalendarDate } from '../../utils/formatDate';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  CalendarDays,
  Coffee,
  MapPin,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { Button, Feedback as RequestFeedback, Input, PageSkeleton } from '../../components/ui';
import { UpcomingEvents } from './EventsPage';
import { StudentMarksOverview } from './MarksPage';
import { TeacherClasses } from '../users/TeacherClasses';

type Navigate = (id: string) => void;
type Teacher = {
  id: string;
  full_name: string;
  department: string | null;
  email: string;
  is_active: boolean;
};
type Section = {
  id: string;
  name: string;
  section: string;
  department: string;
  academic_year: string;
};
type Summary = {
  linked: boolean;
  name: string;
  avatar_url?: string;
  class_name: string;
  division: string;
  roll_number: string;
  face_complete: boolean;
  face_legacy?: boolean;
  date: string;
  schedule_error: string | null;
  schedule: {
    id: string;
    label: string;
    start_time: string;
    end_time: string;
    status?: string;
    room?: string;
    entry_type?: string;
    batch?: string | null;
  }[];
  subjects: { name: string; attended: number; recorded: number }[];
  announcements: { id: string; title: string }[];
};

function useResource<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setData(undefined);
    apiClient
      .get<T>(path, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setData(response.data);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(
            formatApiErrorMessage(cause, 'Could not load this information.'),
          );
      });
    return () => controller.abort();
  }, [path, attempt]);
  return { data, error, retry: () => setAttempt((value) => value + 1) };
}

function Feedback({ error, retry }: { error: string; retry: () => void }) {
  return error ? <RequestFeedback tone="danger" onAction={retry}>{error}</RequestFeedback>
    : <PageSkeleton label="Loading campus information" />;
}

function Panel({
  title,
  action,
  onOpen,
  children,
}: {
  title: string;
  action?: string;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="campus-panel min-w-0 rounded-[var(--radius-card)] border border-border bg-surface p-4 sm:p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-1">
        <h2 className="text-base font-semibold [overflow-wrap:anywhere] sm:text-lg">{title}</h2>
        {action && (
          <Button size="sm" variant="ghost" className="text-primary" onClick={onOpen}>
            {action} <ChevronRight size={14} className="inline" />
          </Button>
        )}
      </header>
      {children}
    </section>
  );
}

export function StudentOverview({ onNavigate }: { onNavigate: Navigate }) {
  const { data, error, retry } = useResource<Summary>(
    '/academic-workspace/overview',
  );
  return (
    <div className="space-y-4">
      {data ? <StudentSummary data={data} onNavigate={onNavigate} /> : <Feedback error={error} retry={retry} />}
      {!data?.linked && <UpcomingEvents onOpen={() => onNavigate('events')} />}
    </div>
  );
}

const campusClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const campusDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short' });

function TodaySchedule({ data }: { data: Summary }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const time = campusDate.format(now) === data.date ? campusClock.format(now) : null;
  const current = time ? data.schedule.find(row => !row.status && row.start_time.slice(0, 5) <= time && time < row.end_time.slice(0, 5)) : undefined;
  const classes = data.schedule.filter(row => row.entry_type !== 'BREAK' && !row.status);
  const next = classes.find(row => time && row.start_time.slice(0, 5) > time);
  const finished = time && classes.length > 0 && classes.every(row => row.end_time.slice(0, 5) <= time);
  return <>
    <p className="mb-3 flex items-center gap-2 text-sm text-text-muted">
      <CalendarDays size={16} aria-hidden="true" />
      <time dateTime={data.date}>
        {new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(data.date))}, {formatCalendarDate(data.date)}
      </time>
    </p>
    {data.schedule_error && <p role="status" className="text-sm text-text-muted">{data.schedule_error}</p>}
    {!data.schedule_error && !data.schedule.length && <p className="text-sm text-text-muted">No classes scheduled today.</p>}
    {finished && <p className="mb-3 text-sm font-medium text-text-muted">No more classes today.</p>}
    <ol className="class-agenda" aria-label="Today’s class periods">
      {data.schedule.map(row => {
        const isBreak = row.entry_type === 'BREAK';
        const timing = row.id === current?.id ? (isBreak ? 'Break now' : 'In progress')
          : row.id === next?.id ? 'Up next' : null;
        return (
          <li key={row.id} className="agenda-period" data-break={isBreak || undefined}
            data-now={row.id === current?.id || undefined} data-next={row.id === next?.id || undefined}>
            <div className="agenda-clock">
              <time className="block text-sm font-semibold" dateTime={row.start_time.slice(0, 5)}>{row.start_time.slice(0, 5)}</time>
              <time className="block text-xs text-text-muted" dateTime={row.end_time.slice(0, 5)}>{row.end_time.slice(0, 5)}</time>
            </div>
            <div className="min-w-0 self-center text-sm">
              {timing && <span className="mb-1 block text-xs font-semibold text-primary">{timing}</span>}
              {isBreak ? <span className="flex items-center gap-2 font-medium"><Coffee size={15} aria-hidden="true" />{row.label}</span>
                : <PeriodDetails label={row.label} isTeB={data.class_name === 'TE-B'} />}
              {(row.room || row.status || (row.batch && row.batch !== 'ALL')) && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
                {row.room && <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden="true" />Room {row.room}</span>}
                {row.batch && row.batch !== 'ALL' && <span>Batch {row.batch}</span>}
                {row.status && <span className="font-semibold">{row.status}</span>}
              </div>}
            </div>
          </li>
        );
      })}
    </ol>
  </>;
}

function StudentSummary({ data, onNavigate }: { data: Summary; onNavigate: Navigate }) {
  const marks = () => onNavigate('marks');
  if (!data.linked)
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Student overview</h1>
        <Panel title={data.name}>
          Ask your administrator to link your account to your student record to
          see attendance and classes.
        </Panel>
      </div>
    );
  const total = data.subjects.reduce((n, row) => n + row.recorded, 0);
  const attended = data.subjects.reduce((n, row) => n + row.attended, 0);
  return (
    <div className="space-y-5">
      <header className="student-welcome">
        <div className="flex min-w-0 items-center gap-3">
          <StudentAvatar name={data.name} avatarUrl={data.avatar_url} size="lg" />
          <div className="min-w-0">
            <h1 className="student-welcome-title [overflow-wrap:anywhere]">
              Hi, {data.name.trim().split(/\s+/)[0]}
            </h1>
            <p className="student-welcome-meta mt-2 text-sm">{data.class_name} · Roll {data.roll_number}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 lg:justify-end">
          <Button variant="primary" className="!rounded-full" icon={<CalendarDays size={16} aria-hidden="true" />} onClick={() => onNavigate('my-timetable')}>My timetable</Button>
          <Button variant="secondary" className="!rounded-full" onClick={() => onNavigate('messages')}>WhatsCat</Button>
        </div>
      </header>
      <div className="student-register">
        <Panel
          title="Today’s timetable"
          action="Full timetable"
          onOpen={() => onNavigate('my-timetable')}
        >
          <TodaySchedule data={data} />
        </Panel>
        <Panel
          title="Attendance"
          action="View history"
          onOpen={() => onNavigate('my-attendance')}
        >
          {total ? (
            <div className="attendance-summary mb-3 rounded-2xl px-4 py-4">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <strong className="text-4xl font-semibold tracking-tight tabular-nums">{((100 * attended) / total).toFixed(1)}%</strong>
                <span className="text-sm text-text-muted">{attended} of {total} classes attended</span>
              </p>
              <meter aria-label="Overall attendance" className="register-progress mt-2 block h-2 w-full" min={0} max={total} value={attended} />
            </div>
          ) : <p className="text-sm text-text-muted">No attendance recorded yet.</p>}
          {data.subjects.length > 0 && <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-border text-xs text-text-muted">
              <tr><th scope="col" className="py-2 font-medium">Subject</th><th scope="col" className="py-2 text-right font-medium">Attendance</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.subjects.map(row => (
                <tr key={row.name}>
                  <th scope="row" className="break-words py-2.5 pr-3 text-left font-medium">{row.name}</th>
                  <td className="whitespace-nowrap py-2.5 text-right tabular-nums">
                    <strong>{row.recorded ? `${((100 * row.attended) / row.recorded).toFixed(1)}%` : '—'}</strong>
                    <span className="block text-xs text-text-muted">{row.attended} / {row.recorded}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>}
        </Panel>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <StudentMarksOverview onOpen={marks} />
        <Panel
          title="Recent announcements"
          action="Class space"
          onOpen={() => onNavigate('classmates')}
        >
          {data.announcements.length ? (
            <ul className="space-y-2">
              {data.announcements.map((item) => (
                <li key={item.id}>{item.title}</li>
              ))}
            </ul>
          ) : (
            'No class announcements yet.'
          )}
        </Panel>
        <UpcomingEvents onOpen={() => onNavigate('events')} />
        <Panel
          title="Face registration"
          action="Manage"
          onOpen={() => onNavigate('student-profile')}
        >
          <p className="flex items-center gap-2">
            <ShieldCheck size={16} />
            {data.face_complete ? 'Registered' : data.face_legacy ? 'Legacy enrollment' : 'Registration incomplete'}
          </p>
        </Panel>
      </div>
    </div>
  );
}

function EditTeacher({
  teacher,
  onSaved,
  onCancel,
}: {
  teacher: Teacher;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(teacher.full_name);
  const [department, setDepartment] = useState(teacher.department ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.put('/academic-workspace/teachers/' + teacher.id, {
        full_name: name,
        department,
      });
      onSaved();
    } catch (cause) {
      setError(formatApiErrorMessage(cause, 'Unable to save teacher profile.'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <form onSubmit={save} className="grid gap-3">
        <Input
          label="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          minLength={2}
          maxLength={128}
        />
        <Input
          label="Department"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          required
          maxLength={64}
        />
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit" loading={busy}>
            Save profile
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
      <TeacherClasses teacherId={teacher.id} />
    </div>
  );
}

export function TeacherProfiles({ admin }: { admin: boolean }) {
  const { data, error, retry } = useResource<Teacher[]>(
    '/academic-workspace/teachers',
  );
  const [edit, setEdit] = useState('');
  const [message, setMessage] = useState('');
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">
        {admin ? 'Teacher profiles' : 'My profile'}
      </h1>
      {message && <p role="status">{message}</p>}
      {!data ? (
        <Feedback error={error} retry={retry} />
      ) : !data.length ? (
        <p>No faculty accounts yet.</p>
      ) : (
        data.map((t) => (
          <Panel key={t.id} title={t.full_name}>
            <p className="break-words text-sm">
              {t.email} · {t.department || 'Department unassigned'} ·{' '}
              {t.is_active ? 'Active' : 'Inactive'}
            </p>
            {admin &&
              (edit === t.id ? (
                <EditTeacher
                  teacher={t}
                  onCancel={() => setEdit('')}
                  onSaved={() => {
                    setEdit('');
                    setMessage('Profile saved.');
                    retry();
                  }}
                />
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setEdit(t.id);
                    setMessage('');
                  }}
                >
                  Manage profile and assignments
                </Button>
              ))}
          </Panel>
        ))
      )}
    </div>
  );
}

export function MyClasses({ onNavigate }: { onNavigate: Navigate }) {
  const { data, error, retry } = useResource<Section[]>(
    '/academic-workspace/my-classes',
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">My classes</h1>
      {!data ? (
        <Feedback error={error} retry={retry} />
      ) : !data.length ? (
        <p>Your administrator has not assigned any classes yet.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((c) => (
            <Panel key={c.id} title={c.name}>
              <p>
                {c.department} · Division {c.section}
              </p>
              <p className="text-sm text-text-muted">{c.academic_year}</p>
            </Panel>
          ))}
        </div>
      )}
      <Button variant="secondary" onClick={() => onNavigate('students')}>
        Open student directory
      </Button>
    </div>
  );
}

export function Preferences() {
  const { data, error, retry } = useResource<{ timezone: string }>(
    '/academic-workspace/institution',
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Panel title="Appearance">
        <div className="flex items-center gap-3">
          Change display theme <ThemeToggle />
        </div>
      </Panel>
      <Panel title="Academic time zone">
        {data ? data.timezone : <Feedback error={error} retry={retry} />}
      </Panel>
    </div>
  );
}

export function AcademicNotices({
  role,
  onNavigate,
}: {
  role: string;
  onNavigate: Navigate;
}) {
  const { data, error, retry } =
    useResource<
      {
        id: string;
        title: string;
        start_date: string;
        status: string;
        updated_at: string;
      }[]
    >('/academic-events');
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Notifications</h1>
      <Panel
        title="Event updates"
        action="Events"
        onOpen={() => onNavigate('events')}
      >
        {!data ? (
          <Feedback error={error} retry={retry} />
        ) : data.length ? (
          <ul className="divide-y divide-border">
            {[...data]
              .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
              .map((event) => (
                <li key={event.id} className="py-2">
                  {event.title} · {event.start_date} · {event.status}
                </li>
              ))}
          </ul>
        ) : (
          'No event updates.'
        )}
      </Panel>
      {role === 'STUDENT' && (
        <Button variant="secondary" onClick={() => onNavigate('classmates')}>
          Open class messages
        </Button>
      )}
    </div>
  );
}
