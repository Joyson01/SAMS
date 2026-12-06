import { useEffect, useState } from 'react';
import { Coffee, MapPin } from 'lucide-react';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { Feedback, PageSkeleton } from '../../components/ui';
import './agenda.css';

interface Entry {
  id: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
  label: string;
  room: string | null;
  batch: string | null;
  entry_type: string;
}
interface Schedule {
  class_name: string;
  batch: string | null;
  entries: Entry[];
}

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Published TE-B even-semester timetable, effective 1 December 2026.
const teBPeriods: Record<string, { subject: string; teacher?: string }> = {
  'SPCC - AM': { subject: 'System Programming and Compiler Construction', teacher: 'Abhishek Mane' },
  'SEAM - AS': { subject: 'Software Engineering and Agile Methodology', teacher: 'Ajay R. Sirsat' },
  'SEAM - PC': { subject: 'Software Engineering and Agile Methodology', teacher: 'Paras Kumari Chaudary' },
  'DL - PK': { subject: 'Deep Learning', teacher: 'Priyanka Kambale' },
  'ICS - RB': { subject: 'Information and Cyber Security', teacher: 'Rashmi Bhat' },
  'MDM - MG': { subject: 'Multidisciplinary Minor', teacher: 'Megha Godboley' },
  OE: { subject: 'Open Elective II' },
  MP: { subject: 'Major Project - I' },
  'H/M': { subject: 'Cyber Security / Augmented Reality & Virtual Reality', teacher: 'Pooja Gharat' },
};

export function PeriodDetails({ label, isTeB }: { label: string; isTeB: boolean }) {
  const suffix = ' (SL)';
  const selfLearning = label.endsWith(suffix);
  const details = isTeB ? teBPeriods[selfLearning ? label.slice(0, -suffix.length) : label] : undefined;
  return <>
    <div className="break-words font-semibold">{details?.subject ?? label}</div>
    {details && (details.teacher || selfLearning) && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
      {details.teacher && <span>{details.teacher}</span>}
      {selfLearning && <span>Self-learning</span>}
    </div>}
  </>;
}

export default function StudentTimetable() {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [selectedDay, setSelectedDay] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    apiClient.get<Schedule>('/student-portal/timetable', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setSchedule(data); })
      .catch(reason => {
        if (!controller.signal.aborted) setError(formatApiErrorMessage(reason, 'Unable to load your timetable.'));
      });
    return () => controller.abort();
  }, [attempt]);

  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());
  const scheduledDays = new Set(schedule?.entries.map(entry => entry.day_of_week));
  const days = [...new Set([...weekdays.slice(0, 5), ...weekdays.slice(5).filter(day => scheduledDays.has(day) || day === today), ...scheduledDays])];
  const day = selectedDay || today;
  const entries = schedule?.entries.filter(entry => entry.day_of_week === day) ?? [];

  const weekEntries = (schedule?.entries ?? []).map(entry => ({
    ...entry, start_time: entry.start_time.slice(0, 5), end_time: entry.end_time.slice(0, 5),
  }));
  const boundaries = [...new Set(weekEntries.flatMap(entry => [entry.start_time, entry.end_time]))].sort();
  const periods = boundaries.slice(0, -1).map((start, index) => ({ start, end: boundaries[index + 1] }))
    .filter(({ start, end }) => weekEntries.some(entry => entry.start_time <= start && entry.end_time >= end));

  const weeklyColumns = view === 'week' ? days.map(name => {
    const dayEntries = weekEntries.filter(entry => entry.day_of_week === name);
    const cells: ({ entries: Entry[]; span: number } | null)[] = [];
    let previous: { entries: Entry[]; span: number } | undefined;
    let previousKey = '';
    for (const { start, end } of periods) {
      const matches = dayEntries.filter(entry => entry.start_time <= start && entry.end_time >= end);
      const key = matches.map(entry => entry.id).join(',');
      if (previous && key && previousKey === key) {
        previous.span++;
        cells.push(null);
      } else {
        previous = { entries: matches, span: 1 };
        previousKey = key;
        cells.push(previous);
      }
    }
    return { name, cells };
  }) : [];

  return <section className="mx-auto max-w-6xl min-w-0 space-y-5">
    <header className="border-b border-border pb-4 text-text">
      <h1 className="text-3xl font-semibold tracking-tight">My timetable</h1>
      {schedule && <p className="mt-2 text-sm text-text-muted">{schedule.class_name} · {schedule.batch ? 'Batch ' + schedule.batch : 'All class periods and lab options'}</p>}
    </header>
    {error ? <Feedback tone="danger" onAction={() => setAttempt(attempt => attempt + 1)}>{error}</Feedback>
      : !schedule ? <PageSkeleton label="Loading your timetable" />
      : <section className="space-y-3 rounded-lg border border-border bg-surface p-4 sm:p-5">
        {!schedule.batch && schedule.entries.some(entry => entry.batch && entry.batch !== 'ALL') &&
          <Feedback>Your lab batch is unassigned. Use the batch confirmed by your college.</Feedback>}
        <div className="mb-4 flex gap-2" role="group" aria-label="Timetable view">
          {(['day', 'week'] as const).map(mode => <button key={mode} type="button" aria-pressed={view === mode}
            onClick={() => setView(mode)} className={`min-h-11 rounded-lg border border-border px-4 text-sm font-semibold ${view === mode ? 'bg-primary text-primary-foreground' : ''}`}>
            {mode === 'day' ? 'Day view' : 'Full week'}
          </button>)}
        </div>
        {view === 'week' && periods.length > 0 ? <div tabIndex={0} role="region" aria-label="Weekly timetable, scroll horizontally to see more days" className="max-w-full overflow-x-auto rounded-lg border border-border">
          <table className="agenda-week w-full table-fixed border-collapse text-start text-sm"
            style={{ minWidth: `${5 + days.length * 9.25}rem` }}>
            <caption className="sr-only">Weekly class periods</caption>
            <thead>
              <tr className="bg-surface-muted">
                <th scope="col" className="sticky start-0 z-10 w-20 bg-surface-muted p-2 text-center">Time</th>
                {days.map(name => <th key={name} scope="col" aria-label={name}
                  aria-current={name === today ? 'date' : undefined}
                  className="border-s border-border p-2 text-center">{name.slice(0, 3)}</th>)}
              </tr>
            </thead>
            <tbody>
              {periods.map(({ start, end }, index) => <tr key={start} className="border-t border-border">
                <th scope="row" className="sticky start-0 z-10 bg-surface p-2 text-center text-xs tabular-nums">
                  <time className="block" dateTime={start}>{start}</time>
                  <time className="font-normal text-text-muted" dateTime={end}>{end}</time>
                </th>
                {weeklyColumns.map(({ name, cells }) => {
                  const cell = cells[index];
                  if (!cell) return null;
                  return <td key={name} rowSpan={cell.span} data-break={cell.entries[0]?.entry_type === 'BREAK' || undefined}
                    className="border-s border-border p-2 align-top">
                    {cell.entries.map(entry => <div key={entry.id} className={`rounded-md px-2 py-1.5 ${entry.batch ? 'bg-primary/10' : ''}`}>
                      <PeriodDetails label={entry.label} isTeB={schedule.class_name === 'TE-B'} />
                      {(entry.room || entry.batch) && <div className="text-xs text-text-muted">{[entry.batch, entry.room].filter(Boolean).join(' · ')}</div>}
                    </div>)}
                  </td>;
                })}
              </tr>)}
            </tbody>
          </table>
        </div> : <>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a day">
          {days.map(value => <button key={value} type="button" aria-label={value === today ? value + ', today' : value}
            aria-pressed={day === value} onClick={() => setSelectedDay(value)}
            className={`min-h-11 rounded-xl px-3 text-sm font-semibold ${day === value ? 'bg-primary text-primary-foreground' : 'bg-surface-muted text-text-muted hover:text-text'}`}>
            {value.slice(0, 3)}
          </button>)}
        </div>
        <h2 className="mt-5 font-semibold">{day}{day === today && <span className="ml-2 text-sm font-normal text-text-muted">Today</span>}</h2>
        {entries.length ? <ol className="student-agenda mt-3 space-y-1.5" aria-label={`${day} class periods`}>{entries.map(entry =>
          <li key={entry.id} className="student-agenda-period" data-break={entry.entry_type === 'BREAK' || undefined}>
            <div className="student-agenda-clock">
              <time className="font-semibold" dateTime={entry.start_time.slice(0, 5)}>{entry.start_time.slice(0, 5)}</time>
              <span aria-hidden="true">–</span>
              <time className="text-text-muted" dateTime={entry.end_time.slice(0, 5)}>{entry.end_time.slice(0, 5)}</time>
            </div>
            <div className="min-w-0 break-words text-base leading-snug">
              {entry.entry_type === 'BREAK' ? <span className="flex items-center gap-2 font-medium"><Coffee size={15} aria-hidden="true" />{entry.label}</span>
                : <PeriodDetails label={entry.label} isTeB={schedule.class_name === 'TE-B'} />}
            </div>
              {(entry.room || (entry.batch && entry.batch !== 'ALL')) && <div className="student-agenda-location flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                {entry.room && <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2 py-1"><MapPin size={14} aria-hidden="true" />Room {entry.room}</span>}
                {entry.batch && entry.batch !== 'ALL' && <span className="text-text-muted">Batch {entry.batch}</span>}
              </div>}
          </li>)}</ol> : <p className="mt-2 text-sm text-text-muted">{schedule.entries.length ? 'No classes scheduled for this day.' : 'No classes have been published for your timetable yet.'}</p>}
        </>}
      </section>}
  </section>;
}
