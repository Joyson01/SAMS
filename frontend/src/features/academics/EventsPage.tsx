import { PageSkeleton } from '../../components/ui/Skeleton';
import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Plus } from 'lucide-react';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { localDate } from '../../utils/formatDate';
import { Button, EmptyState, Feedback, Modal } from '../../components/ui';

export const academicControl =
  'mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text';
const categories = [
  'Class test',
  'Examination',
  'Holiday',
  'Assignment',
  'Parent-teacher meeting',
  'School activity',
  'Sports event',
  'Academic deadline',
  'General announcement',
];
type EventDraft = {
  title: string;
  description: string;
  category: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string;
  roles: string[];
  division: string;
  class_ids: string[];
  priority: string;
  status: string;
};
type EventRow = EventDraft & { id: string; version: number; updated_at: string };
const dateLabel = (value: string) =>
  new Date(value + 'T12:00:00').toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
const newEvent = (): EventDraft => ({
  title: '',
  description: '',
  category: categories[0],
  start_date: localDate(new Date()),
  end_date: localDate(new Date()),
  start_time: null,
  end_time: null,
  location: '',
  roles: ['STUDENT', 'FACULTY'],
  division: '',
  class_ids: [],
  priority: 'Normal',
  status: 'DRAFT',
});

function EventArticle({ entry, edit }: { entry: EventRow; edit?: () => void }) {
  return (
    <article className="space-y-2 border-b border-border py-4 last:border-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="break-words font-semibold">{entry.title}</h3>
        {edit && (
          <Button size="sm" variant="secondary" onClick={edit}>
            Edit event
          </Button>
        )}
      </div>
      <p className="text-sm text-text-muted">
        {entry.category} · {dateLabel(entry.start_date)}
        {entry.end_date !== entry.start_date && ' – ' + dateLabel(entry.end_date)}
        {entry.start_time && ' · ' + entry.start_time.slice(0, 5)}
        {entry.end_time && ' – ' + entry.end_time.slice(0, 5)}
        {entry.priority === 'High' && ' · High priority'}
        {entry.status !== 'PUBLISHED' && ' · ' + entry.status.toLowerCase()}
      </p>
      {entry.location && (
        <p className="flex items-center gap-1.5 text-sm">
          <MapPin size={15} />
          {entry.location}
        </p>
      )}
      {entry.description && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-primary">
            Event details
          </summary>
          <p className="whitespace-pre-wrap break-words text-sm">{entry.description}</p>
        </details>
      )}
    </article>
  );
}

export function UpcomingEvents({ onOpen }: { onOpen?: () => void }) {
  const [items, setItems] = useState<EventRow[]>(),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .get<EventRow[]>('/academic-events', {
        params: { start: localDate(new Date()) },
        signal: controller.signal,
      })
      .then((r) => setItems(r.data.filter((e) => e.status === 'PUBLISHED').slice(0, 3)))
      .catch((e) => {
        if (!controller.signal.aborted) setError(formatApiErrorMessage(e, 'Events unavailable.'));
      });
    return () => controller.abort();
  }, []);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Upcoming events</h2>
        {onOpen && (
          <Button size="sm" variant="ghost" onClick={onOpen}>
            View calendar
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <PageSkeleton label="Loading events" rows={3} />
      ) : items.length ? (
        items.map((e) => <EventArticle key={e.id} entry={e} />)
      ) : (
        <p className="mt-2 text-sm text-text-muted">No upcoming events.</p>
      )}
    </section>
  );
}

export function EventsPage({ role }: { role: string }) {
  const admin = role === 'ADMIN',
    today = localDate(new Date());
  const [items, setItems] = useState<EventRow[]>([]),
    [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [tab, setTab] = useState('Upcoming'),
    [category, setCategory] = useState(''),
    [calendar, setCalendar] = useState(false);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
    [selected, setSelected] = useState(today);
  const [draft, setDraft] = useState<EventDraft | null>(null),
    [editing, setEditing] = useState<EventRow | null>(null),
    [saving, setSaving] = useState(false),
    [formError, setFormError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await apiClient.get<EventRow[]>('/academic-events');
      setItems(data);
      if (admin) setClasses((await apiClient.get('/classes')).data);
    } catch (e) {
      setError(formatApiErrorMessage(e, 'Unable to load events.'));
    } finally {
      setLoading(false);
    }
  }, [admin]);
  useEffect(() => {
    void load();
  }, [load]);
  const filtered = items.filter((e) => !category || e.category === category);
  const shown = filtered.filter((e) =>
    calendar
      ? e.start_date <= selected && e.end_date >= selected
      : tab === 'Today'
        ? e.start_date <= today && e.end_date >= today
        : tab === 'Completed'
          ? e.end_date < today
          : e.end_date >= today,
  );
  const edit = (entry: EventRow | null) => {
    setEditing(entry);
    setDraft(entry ? { ...entry } : newEvent());
    setFormError('');
  };
  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setFormError('');
    try {
      if (editing)
        await apiClient.put('/academic-events/' + editing.id, draft, {
          params: { version: editing.version },
        });
      else await apiClient.post('/academic-events', draft);
      setDraft(null);
      setNotice('Event saved.');
      await load();
    } catch (e) {
      setFormError(formatApiErrorMessage(e, 'Unable to save the event.'));
    } finally {
      setSaving(false);
    }
  }
  const field = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) =>
    setDraft((prev) => (prev ? { ...prev, [key]: value } : null));
  const moveMonth = (n: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + n, 1);
    setMonth(next);
    setSelected(localDate(next));
  };
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Academic events</h1>
        {admin && (
          <Button icon={<Plus size={16} />} onClick={() => edit(null)}>
            Create event
          </Button>
        )}
      </header>
      {notice && <Feedback tone="success">{notice}</Feedback>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Category
          <select
            className={academicControl}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <Button
          variant="secondary"
          aria-pressed={calendar}
          icon={<CalendarDays size={16} />}
          onClick={() => setCalendar(!calendar)}
        >
          {calendar ? 'Show list' : 'Show calendar'}
        </Button>
      </div>
      {calendar ? (
        <section className="rounded-xl border border-border bg-surface p-3">
          <div className="flex items-center justify-between">
            <Button aria-label="Previous month" variant="ghost" onClick={() => moveMonth(-1)}>
              <ChevronLeft />
            </Button>
            <h2 className="font-semibold">
              {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </h2>
            <Button aria-label="Next month" variant="ghost" onClick={() => moveMonth(1)}>
              <ChevronRight />
            </Button>
          </div>
          <div className="grid grid-cols-7 text-center">
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((day) => (
              <span key={day} className="py-2 text-xs text-text-muted">
                {day}
              </span>
            ))}
            {Array.from({ length: (month.getDay() + 6) % 7 }, (_, i) => (
              <span key={'empty' + i} />
            ))}
            {Array.from(
              { length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() },
              (_, i) => {
                const day = localDate(new Date(month.getFullYear(), month.getMonth(), i + 1));
                const count = filtered.filter((e) => e.start_date <= day && e.end_date >= day).length;
                return (
                  <button
                    key={day}
                    aria-label={dateLabel(day) + ', ' + count + ' events'}
                    aria-pressed={selected === day}
                    className={
                      'min-h-11 rounded-lg text-sm ' +
                      (selected === day
                        ? 'bg-primary text-primary-foreground'
                        : count
                          ? 'bg-primary/10 font-bold text-primary'
                          : '')
                    }
                    onClick={() => setSelected(day)}
                  >
                    {i + 1}
                    {count > 0 && (
                      <span aria-hidden="true" className="block text-xs leading-none">
                        •
                      </span>
                    )}
                  </button>
                );
              },
            )}
          </div>
        </section>
      ) : (
        <div role="group" aria-label="Event dates" className="flex flex-wrap gap-2">
          {['Today', 'Upcoming', 'Completed'].map((t) => (
            <Button
              key={t}
              variant={tab === t ? 'primary' : 'secondary'}
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {t}
            </Button>
          ))}
        </div>
      )}
      {error ? (
        <EmptyState
          title="Events unavailable"
          description={error}
          actionLabel="Retry"
          onAction={() => void load()}
        />
      ) : loading ? (
        <PageSkeleton label="Loading events" rows={3} />
      ) : (
        <section className="rounded-xl border border-border bg-surface px-4">
          {calendar && <h2 className="pt-4 font-semibold">{dateLabel(selected)}</h2>}
          {shown.length ? (
            shown.map((e) => (
              <EventArticle key={e.id} entry={e} edit={admin ? () => edit(e) : undefined} />
            ))
          ) : (
            <p className="py-5 text-sm text-text-muted">No events for these filters.</p>
          )}
        </section>
      )}
      <Modal
        isOpen={!!draft}
        title={editing ? 'Edit event' : 'Create event'}
        onClose={() => {
          if (!saving) setDraft(null);
        }}
        maxWidth="lg"
      >
        {draft && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {formError && (
              <p role="alert" className="text-danger">
                {formError}
              </p>
            )}
            <label className="block">
              Title
              <input
                required
                maxLength={160}
                className={academicControl}
                value={draft.title}
                onChange={(e) => field('title', e.target.value)}
              />
            </label>
            <label className="block">
              Description
              <textarea
                maxLength={8000}
                className={academicControl}
                value={draft.description}
                onChange={(e) => field('description', e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['category', 'Category', categories],
                  ['priority', 'Priority', ['Normal', 'High']],
                  ['status', 'Publication status', ['DRAFT', 'PUBLISHED', 'CANCELLED']],
                ] as const
              ).map(([key, label, values]) => (
                <label key={key}>
                  {label}
                  <select
                    className={academicControl}
                    value={draft[key]}
                    onChange={(e) => field(key, e.target.value)}
                  >
                    {values.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              ))}
              {(['start_date', 'end_date', 'start_time', 'end_time'] as const).map((key) => (
                <label key={key} className="capitalize">
                  {key.replace('_', ' ')}
                  <input
                    required={key.endsWith('date')}
                    type={key.endsWith('date') ? 'date' : 'time'}
                    min={key === 'end_date' ? draft.start_date : undefined}
                    className={academicControl}
                    value={draft[key] ?? ''}
                    onChange={(e) => field(key, e.target.value || null)}
                  />
                </label>
              ))}
              <label>
                Location
                <input
                  className={academicControl}
                  maxLength={160}
                  value={draft.location}
                  onChange={(e) => field('location', e.target.value)}
                />
              </label>
            </div>
            <fieldset>
              <legend>Audience</legend>
              {['STUDENT', 'FACULTY'].map((r) => (
                <label key={r} className="mr-4 inline-flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.roles.includes(r)}
                    onChange={(e) =>
                      field(
                        'roles',
                        e.target.checked ? [...draft.roles, r] : draft.roles.filter((x) => x !== r),
                      )
                    }
                  />
                  {r === 'STUDENT' ? 'Students' : 'Teachers'}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Classes</legend>
              <p className="text-xs text-text-muted">Leave all unchecked to include every class.</p>
              <div className="flex max-h-36 flex-wrap gap-x-3 overflow-auto">
                {classes.map((c) => (
                  <label key={c.id} className="inline-flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.class_ids.includes(c.id)}
                      onChange={(e) =>
                        field(
                          'class_ids',
                          e.target.checked
                            ? [...draft.class_ids, c.id]
                            : draft.class_ids.filter((x) => x !== c.id),
                        )
                      }
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block">
              Division (optional)
              <input
                className={academicControl}
                maxLength={16}
                value={draft.division}
                onChange={(e) => field('division', e.target.value)}
              />
            </label>
            <Button disabled={saving || !draft.roles.length} type="submit">
              {saving ? 'Saving…' : 'Save event'}
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
