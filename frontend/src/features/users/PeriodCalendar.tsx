import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AttendanceDateInput } from './AttendanceDateInput';
import { formatCalendarDate } from '../../utils/formatDate';
import { useState } from 'react';

export type PeriodRecord = {
  id: string;
  date: string;
  subject: string;
  subject_name?: string | null;
  status: string;
  start_time: string;
  end_time: string;
};

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const shift = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const weekStart = (date: Date) => shift(date, -((date.getDay() + 6) % 7));
const names: Record<string, string> = {
  'Software Engineering and Agile Methodology': 'SEAM',
  'System Programming and Compiler Construction': 'SPCC',
  'Information and Cyber Security': 'ICS',
  'Multidisciplinary Minor': 'MDM',
};

export function PeriodCalendar({ records }: { records: PeriodRecord[] }) {
  const [week, setWeek] = useState(() => weekStart(new Date()));
  const days = Array.from({ length: 7 }, (_, day) => shift(week, day));

  const slots = new Map<string, PeriodRecord[]>();
  const times = new Set<string>();
  for (const record of records) {
    if (record.date < dateKey(week) || record.date > dateKey(days[6])) continue;
    const start = record.start_time?.slice(0, 5);
    if (!start || !/^\d{2}:\d{2}$/.test(start)) continue;
    times.add(start);
    const key = record.date + '/' + start;
    const entries = slots.get(key) || [];
    entries.push(record);
    slots.set(key, entries);
  }

  const periodStarts = [...times].sort();

  function renderRecord(record: PeriodRecord) {
    const status = record.status.replace(/^MANUAL_/, '');
    const tone = status === 'PRESENT' ? 'border-success bg-success-soft text-success dark:bg-success-fill dark:text-success'
      : status === 'ABSENT' ? 'border-danger bg-danger-soft text-danger dark:bg-danger-fill dark:text-danger'
      : 'border-warning bg-warning-soft text-warning dark:bg-warning-fill dark:text-warning';
    const fullName = record.subject_name || record.subject;
    const isSelfLearning = /\(SL\)|\sSL$/i.test(record.subject);
    const code = names[fullName] || (/^SEAM\b/.test(record.subject) ? 'SEAM' : fullName);
    const title = isSelfLearning && !/\(SL\)|\sSL$/i.test(code) ? code + ' (SL)' : code;
    const description = isSelfLearning && !/\(SL\)|\sSL$/i.test(fullName) ? fullName + ' (SL)' : fullName;
    const content = <>
      <span className="block font-semibold leading-tight">{title}</span>
      <span className="mt-1 block whitespace-nowrap tabular-nums">{record.start_time.slice(0, 5)}–{record.end_time.slice(0, 5)}</span>
      <span className="mt-0.5 block font-medium">{status.toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())}</span>
    </>;
    const style = 'min-w-0 rounded-md border-l-2 px-2 py-2 leading-snug ' + tone;
    return title !== description
      ? <details key={record.id} className={style}>
        <summary title={description} aria-label={'Show subject name: ' + description} className="cursor-pointer list-none rounded-sm [&::-webkit-details-marker]:hidden">{content}</summary>
        <p className="mt-2 border-t border-current/20 pt-1">{description}</p>
      </details>
      : <div key={record.id} className={style}>{content}</div>;
  }

  return <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <div>
        <h2 className="font-semibold">Period-wise attendance</h2>
        <p className="text-xs text-text-muted">{formatCalendarDate(dateKey(week))} – {formatCalendarDate(dateKey(days[6]))}</p>
      </div>
      <div className="flex items-end gap-1">
        <button aria-label="Previous week" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-surface-muted" onClick={() => setWeek(shift(week, -7))}><ChevronLeft size={19} aria-hidden="true" /></button>
        <div className="w-40"><AttendanceDateInput label="Jump to date" value={dateKey(week)}
          onChange={value => setWeek(weekStart(new Date(value + 'T12:00:00')))} /></div>
        <button aria-label="Next week" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-surface-muted" onClick={() => setWeek(shift(week, 7))}><ChevronRight size={19} aria-hidden="true" /></button>
      </div>
    </div>
    {!periodStarts.length && <p className="text-sm text-text-muted">No recorded attendance this week.</p>}
    <div className="overflow-x-auto rounded-lg border border-border" tabIndex={0} role="region" aria-label="Weekly attendance grid">
      <table className="w-full min-w-[720px] table-fixed border-collapse text-left text-xs">
        <thead className="bg-surface-muted">
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-24 bg-surface-muted px-2 py-2">Day</th>
            {periodStarts.map(start => <th key={start} scope="col" className="whitespace-nowrap border-l border-border px-2 py-2 tabular-nums">
              {start}
            </th>)}
          </tr>
        </thead>
        <tbody>{days.map(day => {
          const key = dateKey(day);
          return <tr key={key} className="border-t border-border align-top">
            <th scope="row" className="sticky left-0 z-10 bg-surface px-2 py-1.5 font-semibold">
              {day.toLocaleDateString('en-GB', { weekday: 'short' })}
              <time dateTime={key} className="block whitespace-nowrap font-normal text-text-muted">{formatCalendarDate(key)}</time>
            </th>
            {periodStarts.map(start => <td key={start} className="space-y-1 border-l border-border p-1">
              {slots.get(key + '/' + start)?.map(renderRecord)}
            </td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}
