import { subjectAttendanceTone, type AttendanceKind } from '../../utils/attendanceKind';
import { PeriodDetails } from '../timetable/StudentTimetable';
import { formatCalendarDate } from '../../utils/formatDate';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  CalendarDays,
  Coffee,
  MapPin,
  ChartNoAxesColumn,
  Megaphone,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { Button, Feedback as RequestFeedback, Input, PageSkeleton } from '../../components/ui';
import { UpcomingEvents } from './EventsPage';
import { StudentMarksOverview } from './MarksPage';
import { TeacherClasses } from '../users/TeacherClasses';
import { AcademicPanel as Panel } from './AcademicPanel';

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
  subjects: { name: string; session_type?: AttendanceKind; attended: number; recorded: number }[];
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
    {!data.schedule_error && !data.schedule.length &&
      <OverviewEmpty title="No classes today">Check the full timetable for the rest of the week.</OverviewEmpty>}
    {finished && <p className="mb-3 text-sm font-medium text-text-muted">No more classes today.</p>}
    {data.schedule.length > 0 && <ol className="class-agenda" aria-label="Today’s class periods">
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
    </ol>}
  </>;
}

function OverviewEmpty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-xl bg-surface-muted px-4 py-3">
    <p className="font-medium">{title}</p>
    <p className="mt-1 text-sm text-text-muted">{children}</p>
  </div>;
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
        <StudentAvatar name={data.name} avatarUrl={data.avatar_url} size="lg" />
        <div className="min-w-0">
          <h1 className="student-welcome-title [overflow-wrap:anywhere]">Hi, {data.name.trim().split(/\s+/)[0]}</h1>
          <p className="mt-1 text-sm text-text-muted [overflow-wrap:anywhere]">{data.class_name} · Roll {data.roll_number}</p>
        </div>
      </header>
      <div className="student-register">
        <Panel
          title="Today’s timetable"
          icon={<CalendarDays size={17} aria-hidden="true" />}
          action="Full timetable"
          onOpen={() => onNavigate('my-timetable')}
        >
          <TodaySchedule data={data} />
        </Panel>
        <Panel
          title="Attendance"
          icon={<ChartNoAxesColumn size={17} aria-hidden="true" />}
          action="View history"
          onOpen={() => onNavigate('my-attendance')}
        >
          {total ? (
            <div className="attendance-summary mb-2 rounded-xl px-3 py-2.5">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <strong className="text-3xl font-semibold tracking-tight tabular-nums">{((100 * attended) / total).toFixed(1)}%</strong>
                <span className="text-sm text-text-muted">{attended} of {total} classes attended</span>
              </p>
              <meter aria-label="Overall attendance" className="register-progress mt-1 block h-1.5 w-full" min={0} max={total} value={attended} />
            </div>
          ) : <OverviewEmpty title="No attendance recorded yet">Your records will appear here once a teacher marks attendance.</OverviewEmpty>}
          <div className="space-y-2">
            {([
              ['theory', 'Theory'],
              ['practical', 'Practicals'],
              ['activity', 'Other activities'],
            ] as const).map(([kind, title]) => {
              const subjects = data.subjects.filter(row => (row.session_type ?? 'theory') === kind);
              if (!subjects.length) return null;
              return <div key={kind}>
                <h3 className="rounded-t-lg bg-surface-muted px-2.5 py-1 text-xs font-semibold">{title}</h3>
                <ul className="divide-y divide-border rounded-b-lg border border-border">
                  {subjects.map(row => {
                    const rate = row.recorded ? 100 * row.attended / row.recorded : null;
                    const tone = rate === null ? null : subjectAttendanceTone(rate);
                    return <li key={row.name} className="grid grid-cols-[minmax(0,1fr)_auto_4.25rem] items-center gap-2 px-2.5 py-1.5">
                      <p className="min-w-0 text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{row.name}</p>
                      <span className="whitespace-nowrap text-right text-xs tabular-nums text-text-muted">
                        {row.recorded ? <>
                          <span aria-hidden="true">{row.attended}/{row.recorded}</span>
                          <span className="sr-only">{row.attended} of {row.recorded} attended</span>
                        </> : <span className="sr-only">No classes recorded</span>}
                      </span>
                      {rate !== null && tone && (
                        <span className={`rounded-full border px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums ${tone.className}`}>
                          {rate.toFixed(1)}%<span className="sr-only"> ({tone.label})</span>
                        </span>
                      )}
                    </li>;
                  })}
                </ul>
              </div>;
            })}
          </div>
        </Panel>

        <Panel
          title="Face registration"
          icon={<ShieldCheck size={17} aria-hidden="true" />}
          action="Open profile"
          onOpen={() => onNavigate('student-profile')}
        >
          <p className="text-sm font-medium">
            {data.face_complete ? 'Registered' : data.face_legacy ? 'Legacy enrollment' : 'Registration incomplete'}
          </p>
          {!data.face_complete && <p className="mt-1 text-sm text-text-muted">
            {data.face_legacy ? 'Open your profile to review your saved samples.' : 'Open your profile to complete face setup.'}
          </p>}
        </Panel>
        <Panel
          title="Recent announcements"
          icon={<Megaphone size={17} aria-hidden="true" />}
          action="Class space"
          onOpen={() => onNavigate('classmates')}
        >
          {data.announcements.length ? (
            <ul className="space-y-2 text-sm">
              {data.announcements.map((item) => (
                <li key={item.id} className="[overflow-wrap:anywhere]">{item.title}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-muted">No class announcements yet.</p>
          )}
        </Panel>
        <StudentMarksOverview onOpen={marks} />
        <UpcomingEvents onOpen={() => onNavigate('events')} />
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
