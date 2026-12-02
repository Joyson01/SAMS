import { useEffect, useState } from 'react';
import { CalendarDays, MapPin } from 'lucide-react';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';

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
    <div className="break-words font-semibold">{details?.subject ?? label}{details && selfLearning ? suffix : ''}</div>
    {details?.teacher && <div className="mt-0.5 text-xs font-normal text-text-muted">{details.teacher}</div>}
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

  function weeklyCells(name: string) {
    const dayEntries = weekEntries.filter(entry => entry.day_of_week === name);
    const groups: { key: string; entries: typeof dayEntries; span: number }[] = [];
    for (const { start, end } of periods) {
      const matches = dayEntries.filter(entry => entry.start_time <= start && entry.end_time >= end);
      const key = matches.map(entry => entry.id).join(',');
      const previous = groups[groups.length - 1];
      if (key && previous?.key === key) previous.span++;
      else groups.push({ key, entries: matches, span: 1 });
    }
    return groups.map(({ entries: matches, span }, index) =>
      <td key={index} colSpan={span} className={`border-l border-border p-2 align-top ${matches[0]?.entry_type === 'BREAK' ? 'bg-surface-muted text-text-muted' : ''}`}>
        {matches.map(entry => <div key={entry.id} className={`rounded-md px-2 py-1.5 ${entry.batch ? 'bg-primary/10' : ''}`}>
          <PeriodDetails label={entry.label} isTeB={schedule?.class_name === 'TE-B'} />
          {(entry.room || entry.batch) && <div className="text-xs text-text-muted">{[entry.batch, entry.room].filter(Boolean).join(' · ')}</div>}
        </div>)}
      </td>);
  }

  return <section className="mx-auto max-w-6xl min-w-0 space-y-5">
    <header className="border-b border-border pb-5 text-text">
      <CalendarDays size={25} className="text-primary" aria-hidden="true" />
      <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-3xl">My timetable</h1>
      {schedule && <p className="mt-2 text-sm text-text-muted">{schedule.class_name} · {schedule.batch ? 'Batch ' + schedule.batch : 'All class periods and lab options'}</p>}
    </header>
    {error ? <div role="alert" className="rounded-2xl border border-border bg-surface p-5">{error} <button className="min-h-11 underline" onClick={() => setAttempt(a => a + 1)}>Retry</button></div>
      : !schedule ? <p role="status" className="rounded-2xl border border-border bg-surface p-5">Loading your timetable…</p>
      : <section className="rounded-2xl border border-border bg-surface p-4 sm:p-6">
        {!schedule.batch && <p className="mb-3 text-sm text-text-muted">Your lab batch is unassigned. Follow the practical slots for the batch confirmed by your college.</p>}
        <div className="mb-4 flex gap-2" role="group" aria-label="Timetable view">
          {(['day', 'week'] as const).map(mode => <button key={mode} type="button" aria-pressed={view === mode}
            onClick={() => setView(mode)} className={`min-h-11 rounded-lg border border-border px-4 text-sm font-semibold ${view === mode ? 'bg-primary text-primary-foreground' : ''}`}>
            {mode === 'day' ? 'Day view' : 'Full week'}
          </button>)}
        </div>
        {view === 'week' && periods.length > 0 ? <div tabIndex={0} role="region" aria-label="Weekly timetable, scroll horizontally to see more periods" className="max-w-full overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[78rem] table-fixed border-collapse text-left text-sm">
            <caption className="sr-only">Weekly class periods</caption>
            <thead><tr className="bg-surface-muted"><th scope="col" className="sticky left-0 w-14 bg-surface-muted p-2">Day</th>
              {periods.map(({ start, end }) => <th key={start} scope="col" className="border-l border-border p-2 text-xs tabular-nums"><span className="block">{start}</span><span className="font-normal text-text-muted">{end}</span></th>)}</tr></thead>
            <tbody>{days.map(name => <tr key={name} className="border-t border-border">
              <th scope="row" aria-label={name} className={`sticky left-0 bg-surface p-2 ${name === today ? 'text-primary' : ''}`}>{name.slice(0, 3)}</th>
              {weeklyCells(name)}
            </tr>)}</tbody>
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
        {entries.length ? <ul className="mt-3 space-y-2">{entries.map(entry =>
          <li key={entry.id} className={`grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-lg border border-border px-3 py-2.5 sm:grid-cols-[9rem_1fr_auto] ${entry.entry_type === 'BREAK' ? 'bg-surface-muted text-text-muted' : entry.batch ? 'bg-primary/10' : 'bg-surface'}`}>
            <span className="text-sm font-medium tabular-nums text-primary">{entry.start_time.slice(0, 5)} – {entry.end_time.slice(0, 5)}</span>
            <div className="min-w-0">
              <PeriodDetails label={entry.label} isTeB={schedule.class_name === 'TE-B'} />
              {entry.batch && <span className="text-xs font-semibold text-primary">{entry.batch}</span>}
            </div>
            {entry.room && <span className="col-start-2 flex items-center gap-1.5 text-sm text-text-muted sm:col-start-3"><MapPin size={15} aria-hidden="true" />{entry.room}</span>}
          </li>)}</ul> : <p className="mt-2 text-sm text-text-muted">{schedule.entries.length ? 'No classes scheduled for this day.' : 'No classes have been published for your timetable yet.'}</p>}
        </>}
      </section>}
  </section>;
}
