import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { Button, Input } from '../../components/ui';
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
  date: string;
  schedule_error: string | null;
  schedule: {
    id: string;
    label: string;
    start_time: string;
    end_time: string;
    status?: string;
    room?: string;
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
  return error ? (
    <div role="alert" className="rounded-xl border border-border p-4">
      {error}{' '}
      <Button variant="secondary" onClick={retry}>
        Retry
      </Button>
    </div>
  ) : (
    <p role="status" className="p-4 text-text-muted">
      Loading…
    </p>
  );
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
    <section className="min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action && (
          <Button size="sm" variant="ghost" onClick={onOpen}>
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
      <UpcomingEvents onOpen={() => onNavigate('events')} />
    </div>
  );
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
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-3 border-b border-border pb-4">
        <StudentAvatar name={data.name} avatarUrl={data.avatar_url} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-semibold">{data.name}</h1>
          <p className="text-sm text-text-muted">
            {data.class_name} · Division {data.division} · Roll{' '}
            {data.roll_number}
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => onNavigate('student-profile')}
        >
          My profile
        </Button>
      </header>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Today’s timetable"
          action="Full timetable"
          onOpen={() => onNavigate('my-timetable')}
        >
          <p className="mb-2 flex items-center gap-2 text-sm text-text-muted">
            <CalendarDays size={16} />
            {data.date}
          </p>
          {data.schedule_error ||
            (!data.schedule.length && 'No lectures scheduled today.')}
          {data.schedule.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-baseline gap-x-4 border-b border-border py-2 text-sm"
            >
              <strong>
                {row.start_time.slice(0, 5)}–{row.end_time.slice(0, 5)}
              </strong>
              <span>{row.label}</span>
              {row.status && <strong>{row.status}</strong>}
              {row.room && <span className="text-text-muted">{row.room}</span>}
            </div>
          ))}
        </Panel>
        <Panel
          title="Attendance"
          action="View history"
          onOpen={() => onNavigate('my-attendance')}
        >
          <p className="flex items-center gap-2 text-text-muted">
            <ClipboardCheck size={16} />
            {total
              ? attended + ' of ' + total + ' recorded classes'
              : 'No attendance recorded yet.'}
          </p>
          {total > 0 && (
            <p className="my-2 text-3xl font-semibold">
              {((100 * attended) / total).toFixed(1)}%
            </p>
          )}
          {data.subjects.map((row) => (
            <div
              key={row.name}
              className="flex justify-between gap-3 border-t border-border py-2 text-sm"
            >
              <span>{row.name}</span>
              <strong>
                {((100 * row.attended) / row.recorded).toFixed(1)}%
              </strong>
            </div>
          ))}
        </Panel>
      </div>
      <StudentMarksOverview onOpen={marks} />
      <div className="grid gap-4 lg:grid-cols-2">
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
        <Panel
          title="Face registration"
          action="Manage"
          onOpen={() => onNavigate('student-profile')}
        >
          <p className="flex items-center gap-2">
            <ShieldCheck size={16} />
            {data.face_complete ? 'Registered' : 'Registration incomplete'}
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
