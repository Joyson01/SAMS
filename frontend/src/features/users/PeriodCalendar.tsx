import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AttendanceDateInput } from './AttendanceDateInput';
import { formatCalendarDate } from '../../utils/formatDate';
import { useState } from 'react';
import type { AttendanceKind } from '../../utils/attendanceKind';

export type PeriodRecord = {
  id: string;
  date: string;
  subject: string;
  subject_name?: string | null;
  status: string;
  session_type?: AttendanceKind;
  room?: string | null;
  start_time: string;
  end_time: string;
};

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const shift = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const weekStart = (date: Date) => shift(date, -((date.getDay() + 6) % 7));
const clockMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clockLabel = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const names: Record<string, string> = {
  'Software Engineering and Agile Methodology': 'SEAM',
  'System Programming and Compiler Construction': 'SPCC',
  'Information and Cyber Security': 'ICS',
  'Multidisciplinary Minor': 'MDM',
};

export function PeriodCalendar({ records }: { records: PeriodRecord[] }) {
  const [week, setWeek] = useState(() => weekStart(new Date()));
  const days = Array.from({ length: 7 }, (_, day) => shift(week, day));

  const slots = new Map<string, { record: PeriodRecord; continued: boolean; slotEnd?: string }[]>();
  const endTimes = new Map<string, string | undefined>();
  const first = dateKey(week);
  const last = dateKey(days[6]);
  for (const record of records) {
    if (record.date < first || record.date > last) continue;
    const start = record.start_time?.slice(0, 5);
    if (!start || !/^\d{2}:\d{2}$/.test(start)) continue;
    const rawEnd = record.end_time?.slice(0, 5);
    const end = rawEnd && /^\d{2}:\d{2}$/.test(rawEnd) && rawEnd > start ? rawEnd : undefined;
    const starts = [start];
    if (record.session_type === 'practical' && end) {
      for (let minute = clockMinutes(start) + 60; minute < clockMinutes(end); minute += 60) {
        starts.push(clockLabel(minute));
      }
    }
    for (const [index, slotStart] of starts.entries()) {
      const slotEnd = starts[index + 1] ?? end;
      const earliestEnd = endTimes.get(slotStart);
      endTimes.set(slotStart, slotEnd && (!earliestEnd || slotEnd < earliestEnd) ? slotEnd : earliestEnd);
      const key = record.date + '/' + slotStart;
      const entries = slots.get(key) ?? [];
      entries.push({ record, continued: index > 0, slotEnd });
      slots.set(key, entries);
    }
  }

  const periodStarts = [...endTimes.keys()].sort();

  function renderRecord(record: PeriodRecord, continued: boolean, end?: string, rowEnd?: string) {
    const status = record.status.replace(/^MANUAL_/, '');
    const tone = status === 'PRESENT' ? 'border-success-border bg-success-soft text-success'
      : status === 'ABSENT' ? 'border-danger-border bg-danger-soft text-danger'
      : 'border-warning-border bg-warning-soft text-warning';
    const fullName = record.subject_name || record.subject;
    const isSelfLearning = /\(SL\)|\sSL$/i.test(record.subject);
    const code = names[fullName] || (/^SEAM\b/.test(record.subject) ? 'SEAM' : fullName);
    const title = isSelfLearning && !/\(SL\)|\sSL$/i.test(code) ? code + ' (SL)' : code;
    const description = isSelfLearning && !/\(SL\)|\sSL$/i.test(fullName) ? fullName + ' (SL)' : fullName;
    const content = <>
      <span className="block font-semibold leading-tight">{title}</span>
      {record.session_type === 'practical' && <span className="block text-[.7rem] font-medium">
        {continued ? 'Practical continued' : 'Practical'}{record.room ? ` · ${record.room}` : ''}
      </span>}
      <span className="mt-0.5 block font-medium">{status.toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())}</span>
      {end && end !== rowEnd && <time dateTime={end} className="block whitespace-nowrap tabular-nums">Until {end}</time>}
    </>;
    const style = 'min-w-0 rounded-md border-s-2 px-2 py-1.5 leading-snug [overflow-wrap:anywhere] ' + tone;
    return title !== description
      ? <details key={record.id} className={style}>
        <summary title={description} aria-label={'Show subject name: ' + description + (continued ? ' (continued)' : '')} className="cursor-pointer list-none rounded-sm [&::-webkit-details-marker]:hidden">{content}</summary>
        <p className="mt-2 border-t border-current/20 pt-1">{description}</p>
      </details>
      : <div key={record.id} className={style}>{content}</div>;
  }

  return <section aria-labelledby="period-attendance-heading" className="space-y-3 rounded-xl border border-border bg-surface p-4">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <div>
        <h2 id="period-attendance-heading" className="font-semibold">Period-wise attendance</h2>
        <p className="text-xs text-text-muted">{formatCalendarDate(first)} – {formatCalendarDate(last)}</p>
      </div>
      <div className="flex items-end gap-1">
        <button aria-label="Previous week" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-surface-muted" onClick={() => setWeek(shift(week, -7))}><ChevronLeft size={19} aria-hidden="true" /></button>
        <div className="w-40 min-w-0"><AttendanceDateInput label="Jump to date" value={first}
          onChange={value => setWeek(weekStart(new Date(value + 'T12:00:00')))} /></div>
        <button aria-label="Next week" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-surface-muted" onClick={() => setWeek(shift(week, 7))}><ChevronRight size={19} aria-hidden="true" /></button>
      </div>
    </div>
    <div className="overflow-x-auto rounded-lg border border-border" tabIndex={0} role="region" aria-label="Weekly attendance grid">
      {periodStarts.length ? <table className="w-full min-w-[51rem] table-fixed border-collapse text-start text-xs">
        <caption className="sr-only">Attendance by day and start time</caption>
        <thead className="bg-surface-muted">
          <tr>
            <th scope="col" className="sticky start-0 z-10 w-[4.25rem] bg-surface-muted p-2 text-center">Time</th>
            {days.map(day => {
              const key = dateKey(day);
              return <th key={key} scope="col" className="border-s border-border p-2 text-center">
                {day.toLocaleDateString('en-GB', { weekday: 'short' })}
                <time dateTime={key} className="block whitespace-nowrap font-normal text-text-muted">{formatCalendarDate(key)}</time>
              </th>;
            })}
          </tr>
        </thead>
        <tbody>{periodStarts.map(start => {
          const rowEnd = endTimes.get(start);
          return <tr key={start} className="border-t border-border align-top">
            <th scope="row" className="sticky start-0 z-10 bg-surface p-2 text-center tabular-nums">
              <time dateTime={start} className="block">{start}</time>
              {rowEnd && <time dateTime={rowEnd} className="block font-normal text-text-muted">{rowEnd}</time>}
            </th>
            {days.map(day => {
              const key = dateKey(day);
              return <td key={key} className="space-y-1 border-s border-border p-1">
                {slots.get(key + '/' + start)?.map(({ record, continued, slotEnd }) => renderRecord(record, continued, slotEnd, rowEnd))}
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table> : <p className="px-3 py-4 text-sm text-text-muted">No recorded attendance this week.</p>}
    </div>
  </section>;
}
