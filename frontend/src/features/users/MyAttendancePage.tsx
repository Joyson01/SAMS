import { PageSkeleton } from '../../components/ui/Skeleton';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Download, ScanFace, SlidersHorizontal } from 'lucide-react';
import { Button, EmptyState, Modal, Skeleton, StatusBadge } from '../../components/ui';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { formatCalendarDate } from '../../utils/formatDate';
import { attendanceKindLabel, subjectAttendanceTone, type AttendanceKind } from '../../utils/attendanceKind';
import { AttendanceDateInput } from './AttendanceDateInput';
import { PeriodCalendar, type PeriodRecord } from './PeriodCalendar';
import { CorrectionForm, FaceMatchPanel, FaceRequests, FaceUpdateForm, fieldClass, type RequestState } from './StudentRequests';
import { StudentProfileCard } from './StudentProfileCard';

type StudentProfile = {
  status?: string;
  display_name?: string;
  avatar_url?: string | null;
  name: string;
  student_id: string;
  student_pid: string;
  roll_number: string;
  department: string;
  class_name: string;
  section: string;
  admission_academic_year: number | null;
  academic_year_range: string | null;
  branch: string | null;
  current_semester: number | null;
  email: string | null;
  mobile_number: string | null;
  discipline: string | null;
};

type AttendanceItem = PeriodRecord & { remarks: string | null; subject_name?: string | null };
type PersonalAttendance = { linked: boolean; profile?: StudentProfile; items: AttendanceItem[] };
const noAttendance: AttendanceItem[] = [];
const presenceStatuses = new Set(['PRESENT', 'LATE', 'MANUAL_PRESENT']);

function attendanceSubject(label: string): string {
  const name = label.trim();
  return name.replace(/(?:\s*\(SL\)|\s+SL)$/i, '').trimEnd() || name;
}

function attendanceCourse(row: AttendanceItem) {
  const name = attendanceSubject(row.subject_name || row.subject);
  const kind = row.session_type ?? 'theory';
  return { name, kind, key: JSON.stringify([name, kind]) };
}

const subjectGroups: { kind: AttendanceKind; heading: string }[] = [
  { kind: 'theory', heading: 'Theory' },
  { kind: 'practical', heading: 'Practical / Tutorial' },
  { kind: 'activity', heading: 'Other activities' },
];

function downloadAttendance(items: AttendanceItem[]) {
  const escapeCell = (value: string) => {
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const rows = [
    ['Date', 'Start', 'End', 'Subject', 'Status', 'Session type'],
    ...items.map(row => [formatCalendarDate(row.date), row.start_time || '', row.end_time || '', row.subject, row.status, attendanceKindLabel[attendanceCourse(row).kind]]),
  ];
  const csv = rows.map(row => row.map(escapeCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'my-attendance.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const AttendanceDashboard = memo(function AttendanceDashboard({ items, requests, onSaved }: { items: AttendanceItem[]; requests: RequestState | null; onSaved: () => void }) {
  const [subject, setSubject] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [target, setTarget] = useState('75');
  const subjects = useMemo(() => {
    const courses = new Map(items.map(row => {
      const course = attendanceCourse(row);
      return [course.key, course] as const;
    }));
    return [...courses.values()].sort((a, b) => a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind));
  }, [items]);
  const datesValid = !from || !to || from <= to;
  const filtered = useMemo(() => datesValid ? items.filter(row =>
    (!subject || attendanceCourse(row).key === subject) && (!from || row.date >= from) && (!to || row.date <= to)
  ) : noAttendance, [datesValid, from, items, subject, to]);
  const attended = filtered.filter(row => presenceStatuses.has(row.status)).length;
  const total = filtered.length;
  const percentage = total ? (attended * 100 / total).toFixed(1) : '0';
  const targetPercent = Number(target);
  const targetValid = Number.isInteger(targetPercent) && targetPercent >= 1 && targetPercent <= 100;
  const needed = targetPercent < 100
    ? Math.max(0, Math.ceil((targetPercent * total - 100 * attended) / (100 - targetPercent)))
    : null;

  const missing = filtered.filter(row => row.status === 'ABSENT' || row.status === 'MANUAL_ABSENT').length;
  const activeFilters = [subject, from, to].filter(Boolean).length;
  const bySubject = new Map<string, { attended: number; total: number }>();
  for (const row of filtered) {
    const { key } = attendanceCourse(row);
    const summary = bySubject.get(key) ?? { attended: 0, total: 0 };
    summary.total++;
    if (presenceStatuses.has(row.status)) summary.attended++;
    bySubject.set(key, summary);
  }

  return <>
    <section aria-labelledby="subject-attendance-heading" className="space-y-3 rounded-xl border border-border bg-surface p-4 sm:p-5">
      <h2 id="subject-attendance-heading" className="font-semibold">Subject-wise attendance</h2>
      {items.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal size={16} aria-hidden="true" /> Filters
            {activeFilters > 0 && <span className="text-primary">{activeFilters} active</span>}
            <ChevronDown size={16} className="ms-auto shrink-0 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="grid gap-3 pb-3 sm:grid-cols-3">
            <div className="min-w-0">
              <label htmlFor="subject-attendance-filter" className="block text-sm font-medium">Subject</label>
              <select id="subject-attendance-filter" className={fieldClass} value={subject} onChange={event => setSubject(event.target.value)}>
                <option value="">All subjects</option>
                {subjects.map(course => <option key={course.key} value={course.key}>{course.name} · {attendanceKindLabel[course.kind]}</option>)}
              </select>
            </div>
            <AttendanceDateInput label="From" value={from} onChange={setFrom} optional />
            <AttendanceDateInput label="To" value={to} onChange={setTo} optional />
            {activeFilters > 0 && <Button variant="ghost" className="justify-self-start" onClick={() => {
              setSubject(''); setFrom(''); setTo('');
            }}>Clear filters</Button>}
          </div>
        </details>
      )}
      {!datesValid ? <p role="alert" className="text-sm text-danger">Choose an end date on or after the start date.</p>
        : !total ? <p className="text-sm text-text-muted">{items.length ? 'No sessions match these filters.' : 'No attendance recorded yet.'}</p>
        : <div className="overflow-hidden rounded-lg border border-border">
          <table aria-labelledby="subject-attendance-heading" className="w-full table-fixed text-sm">
            <thead>
              <tr className="bg-surface-muted text-text">
                <th scope="col" className="px-2 py-3 text-start font-semibold sm:px-4">Subject</th>
                <th scope="col" className="w-11 px-1.5 py-3 text-end font-semibold sm:w-20 sm:px-4">Total</th>
                <th scope="col" className="w-[4.25rem] px-1.5 py-3 text-end font-semibold sm:w-24 sm:px-4">Attended</th>
                <th scope="col" aria-label="Attendance percentage" className="w-[4.75rem] px-2 py-3 text-end font-semibold sm:w-28 sm:px-4">%</th>
              </tr>
            </thead>
            {subjectGroups.map(({ kind, heading }) => {
              const courses = subjects.filter(course => course.kind === kind && bySubject.has(course.key));
              if (!courses.length) return null;
              return <tbody key={kind}>
                <tr className="border-t border-border">
                  <th scope="rowgroup" colSpan={4} className="bg-surface-muted/60 px-2 py-2 text-start text-xs font-semibold text-text-muted sm:px-4">{heading}</th>
                </tr>
                {courses.map(course => {
                  const summary = bySubject.get(course.key)!;
                  const rate = summary.attended * 100 / summary.total;
                  const tone = subjectAttendanceTone(rate);
                  return <tr key={course.key} className="border-t border-border hover:bg-surface-muted/30">
                    <th scope="row" className="break-words px-2 py-3 text-start font-medium leading-snug sm:px-4 sm:text-base">{course.name}</th>
                    <td className="px-1.5 py-3 text-end font-medium tabular-nums sm:px-4">{summary.total}</td>
                    <td className="px-1.5 py-3 text-end font-medium tabular-nums sm:px-4">{summary.attended}</td>
                    <td className="px-2 py-3 text-end sm:px-4">
                      <span className={`inline-block whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-semibold tabular-nums sm:px-2 sm:text-sm ${tone.className}`} title={tone.label}>
                        {rate.toFixed(1)}%<span className="sr-only"> · {tone.label}</span>
                      </span>
                    </td>
                  </tr>;
                })}
              </tbody>;
            })}
          </table>
        </div>}
    </section>

    <section aria-labelledby="attendance-overview-heading" className="rounded-xl border border-border bg-surface p-4 sm:p-5">
      <h2 id="attendance-overview-heading" className="font-semibold">Attendance overview</h2>
      {total > 0 ? <div className="mt-3 rounded-lg bg-surface-muted p-3 sm:p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-3xl font-semibold tabular-nums">{percentage}%</p>
          <p className="text-sm text-text-muted">{attended} of {total} sessions attended</p>
        </div>
        <progress aria-label="Attendance rate" value={Number(percentage)} max={100}
          className="mt-2 block h-1.5 w-full accent-primary" />
        <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-sm text-text-muted">
          <span>{missing} {missing === 1 ? 'absence' : 'absences'}</span>
          {attended * 100 < 75 * total && <span className="font-medium text-warning">Below 75%</span>}
        </div>
      </div> : <p className="mt-3 text-sm text-text-muted">{items.length ? 'No sessions match these filters.' : 'No attendance recorded yet.'}</p>}

      {items.length > 0 && <div className="mt-3 border-t border-border">
        {total > 0 && <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            Attendance target
            <ChevronDown size={16} className="ms-auto shrink-0 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="space-y-2 pb-2">
            <label className="block max-w-40 text-sm font-medium">Target percentage
              <input className={fieldClass} type="number" min="1" max="100" step="1" value={target}
                onChange={event => setTarget(event.target.value)} />
            </label>
            <p className="text-sm" aria-live="polite">
              {!targetValid ? 'Enter a whole percentage from 1 to 100.'
                : 100 * attended >= targetPercent * total ? 'You’ve reached this target.'
                : needed === null ? 'A 100% target is out of reach with the current records.'
                : `Attend the next ${needed} consecutive ${needed === 1 ? 'session' : 'sessions'} to reach this target.`}
            </p>
            <p className="text-xs text-text-muted">Based on the records in this view.</p>
          </div>
        </details>}
      </div>}
    </section>

    <PeriodCalendar records={items} />

    {total > 0 && <AttendanceHistory key={JSON.stringify([subject, from, to])} rows={filtered} requests={requests} onSaved={onSaved} />}
  </>;
});

const historyPageSize = 12;

const AttendanceHistory = memo(function AttendanceHistory({ rows, requests, onSaved }: {
  rows: AttendanceItem[];
  requests: RequestState | null;
  onSaved: () => void;
}) {
  const [page, setPage] = useState(0);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const sorted = useMemo(() => [...rows].sort((a, b) =>
    b.date.localeCompare(a.date) || (b.start_time || '').localeCompare(a.start_time || '')), [rows]);
  const lastPage = Math.ceil(sorted.length / historyPageSize) - 1;
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * historyPageSize;
  const visible = sorted.slice(start, start + historyPageSize);
  const corrections = useMemo(() => {
    const byRecord = new Map<string, RequestState['items'][number]>();
    for (const request of requests?.items ?? []) {
      if (request.record_id && !byRecord.has(request.record_id)) byRecord.set(request.record_id, request);
    }
    return byRecord;
  }, [requests]);

  function goToPage(next: number) {
    setPage(next);
    historyHeading.current?.focus({ preventScroll: true });
    historyHeading.current?.scrollIntoView({ block: 'start' });
  }

  return <section aria-labelledby="attendance-history-heading" className="rounded-xl border border-border bg-surface">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
      <h2 ref={historyHeading} tabIndex={-1} id="attendance-history-heading" className="font-semibold">Session history</h2>
      <Button variant="secondary" size="sm" icon={<Download size={15} aria-hidden="true" />} onClick={() => downloadAttendance(rows)}>Download CSV</Button>
    </header>
    <div aria-label="Session history records" className="divide-y divide-border">
      {visible.map((row, index) => {
        const newDay = index === 0 || visible[index - 1].date !== row.date;
        const course = row.subject_name || row.subject;
        const selfLearning = attendanceSubject(row.subject) !== row.subject.trim()
          && attendanceSubject(course) === course.trim();
        return <div key={row.id}>
          {newDay && <h3 className="bg-surface-muted px-4 py-2 text-sm font-semibold text-text-muted sm:px-5">
            <time dateTime={row.date}>{formatCalendarDate(row.date)}</time>
          </h3>}
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium [overflow-wrap:anywhere]">{course}{selfLearning ? ' (SL)' : ''}</span>
                <span className="block text-xs tabular-nums text-text-muted">
                  {row.session_type && attendanceKindLabel[row.session_type]}
                  {row.start_time && row.end_time && `${row.session_type ? ' · ' : ''}${row.start_time.slice(0, 5)}–${row.end_time.slice(0, 5)}`}
                  {row.session_type === 'practical' && row.room && ` · ${row.room}`}
                </span>
              </span>
              <StatusBadge status={row.status} category="attendance" className="shrink-0" />
              <ChevronDown size={15} className="shrink-0 text-text-muted group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-2 px-4 pb-3 sm:px-5">
              {course !== row.subject && <p className="text-xs text-text-muted">{row.subject}</p>}
              {row.remarks && <p className="text-sm text-text-muted [overflow-wrap:anywhere]">{row.remarks}</p>}
              {requests ? <CorrectionForm record={row} request={corrections.get(row.id)} onSaved={onSaved} />
                : !row.remarks && <p className="text-sm text-text-muted">No additional details.</p>}
            </div>
          </details>
        </div>;
      })}
    </div>
    {lastPage > 0 && <nav aria-label="Session history pages" className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-5">
      <span className="text-xs tabular-nums text-text-muted" aria-live="polite">{start + 1}–{start + visible.length} of {sorted.length}</span>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={currentPage === 0} onClick={() => goToPage(currentPage - 1)}>Previous</Button>
        <Button size="sm" variant="secondary" disabled={currentPage === lastPage} onClick={() => goToPage(currentPage + 1)}>Next</Button>
      </div>
    </nav>}
  </section>;
});

type FacePanel = 'setup' | 'check' | 'update' | 'remove' | 'registration-reminder';

const faceReminderKey = 'sams_face_registration_reminder_seen';

export function MyAttendancePage({ profileView = false }: { profileView?: boolean }) {
  const [facePanel, setFacePanel] = useState<FacePanel | null>(null);
  const [data, setData] = useState<PersonalAttendance | null>(null);
  const [removing,setRemoving] = useState(false);
  const [removalError,setRemovalError] = useState('');
  const [error, setError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [requests, setRequests] = useState<RequestState | null>(null);
  const loadRequests = useCallback(async () => {
    try {
      setRequests((await apiClient.get<RequestState>('/student-portal/requests')).data);
      setRequestError('');
    } catch (err) {
      setRequestError(formatApiErrorMessage(err, 'Unable to load student requests.'));
    }
  }, []);
  const refreshRequests = useCallback(() => { void loadRequests(); }, [loadRequests]);
  const load = useCallback(async () => {
    try {
      setData((await apiClient.get<PersonalAttendance>('/auth/my-attendance')).data);
      setError('');
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Unable to load attendance.'));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const linked = Boolean(data?.linked);
  useEffect(() => { if (linked) void loadRequests(); }, [linked, loadRequests]);

  const items = data?.items ?? noAttendance;
  const hasFaceSamples = Boolean(requests?.existing_poses.length);
  const checkedFaceReminder = useRef(false);
  useEffect(() => {
    if (!profileView || !linked || !requests || requestError || checkedFaceReminder.current) return;
    checkedFaceReminder.current = true;
    if (hasFaceSamples || sessionStorage.getItem(faceReminderKey)) return;
    sessionStorage.setItem(faceReminderKey, '1');
    setFacePanel('registration-reminder');
  }, [profileView, linked, requests, requestError, hasFaceSamples]);
  const faceActions: { id: FacePanel; title: string }[] = [];
  if (!hasFaceSamples || (requests && requests.existing_poses.length < requests.required_poses.length) || requests?.can_update_face || facePanel === 'setup') {
    faceActions.push({
      id: 'setup',
      title: facePanel === 'setup' ? 'Close face setup' : hasFaceSamples ? 'Open face setup' : 'Register face',
    });
  }
  faceActions.push({ id: 'check', title: 'Test recognition' });
  if (hasFaceSamples || requests?.consent_active) faceActions.push({id:'remove',title:hasFaceSamples?'Remove face data':'Withdraw consent'});
  if (hasFaceSamples) {
    faceActions.push({
      id: 'update',
      title: requests?.can_update_face ? 'Update approval'
        : requests?.face_update_request?.status === 'PENDING' ? 'View pending request' : 'Request face update',
    });
  }

  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="overflow-hidden border-b border-border pb-5 text-text">
      <h1 className="text-3xl font-semibold tracking-tight">{profileView ? 'My profile' : 'My attendance'}</h1>
    </header>
    {error ? <EmptyState title="Student record unavailable" description={error} actionLabel="Retry" onAction={() => void load()} />
      : !data ? <div role="status"><span className="sr-only">Loading student record…</span><Skeleton className="h-48" /></div>
      : !data.linked ? <EmptyState title="Connect your student record" description="Ask your administrator to link your account using your roll number and student code." />
      : profileView ? <>
        <StudentProfileCard portalNames={data?.profile ?? undefined} onSaved={()=>void load()}/>
        {requests && <section className={`rounded-2xl border ${hasFaceSamples ? 'border-border bg-surface' : 'border-primary/30 bg-primary/5'}`} aria-labelledby="face-setup-heading">
          <div className="flex flex-wrap items-start gap-3 p-5">
            <ScanFace size={24} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1 basis-44">
              <h2 id="face-setup-heading" className="font-semibold">{hasFaceSamples ? 'Face recognition' : 'Register your face for attendance'}</h2>
              <p className="mt-1 text-sm text-text-muted">
                {requests.existing_poses.some(p => /^SAMPLE_\d+$/.test(p)) && <span className="block font-semibold text-text">Legacy face samples saved</span>}
                {requests.existing_poses.filter(p => requests.required_poses.includes(p)).length} of {requests.required_poses.length} guided poses{requests.last_face_update && ' · Updated ' + new Date(requests.last_face_update).toLocaleDateString()}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 px-5 pb-5">
            {faceActions.map(({ id, title }) => (
              <Button key={id} aria-expanded={facePanel === id}
                variant={facePanel === id || id === 'setup' ? 'primary' : 'secondary'}
                icon={id === 'setup' ? <ScanFace size={16} aria-hidden="true" /> : undefined}
                onClick={() => setFacePanel(current => current === id ? null : id)}>{title}</Button>
            ))}
          </div>
          <Modal isOpen={!!facePanel} onClose={()=>{if(!removing)setFacePanel(null);}} title={facePanel === 'registration-reminder' ? 'Set up face registration' : facePanel==='remove'?'Remove your face data?':facePanel==='setup'?'Register your face':facePanel==='check'?'Test recognition':'Request face update'} maxWidth={facePanel === 'check' ? '4xl' : facePanel === 'registration-reminder' ? 'md' : '2xl'} align={facePanel === 'check' ? 'top' : 'center'}>
            {facePanel==='remove' && <div className="space-y-3"><p>Your saved templates will be deleted and consent withdrawn. Your teacher can continue marking attendance manually.</p>{removalError && <p role="alert">{removalError}</p>}<Button variant="danger" loading={removing} onClick={async()=>{setRemoving(true);setRemovalError('');try{await apiClient.delete('/student-profiles/me/biometric');await loadRequests();setFacePanel(null);}catch(e){setRemovalError(formatApiErrorMessage(e,'Unable to remove face data.'));}finally{setRemoving(false);}}}>Remove face data</Button></div>}
            {facePanel === 'registration-reminder' && (
              <div className="space-y-4">
                <p className="text-sm text-text-muted">You don’t have any saved face samples. You can register now to use face recognition for attendance, or come back later from My profile.</p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" onClick={() => setFacePanel(null)}>Later</Button>
                  <Button icon={<ScanFace size={16} aria-hidden="true" />} onClick={() => setFacePanel('setup')}>Start face setup</Button>
                </div>
              </div>
            )}
            {facePanel === 'setup' && <FaceRequests state={requests} onSaved={() => void loadRequests()} />}
            {facePanel === 'check' && <FaceMatchPanel />}
            {facePanel === 'update' && <FaceUpdateForm state={requests} onSaved={() => void loadRequests()} />}
          </Modal>
        </section>}
        {!requests && !requestError && <PageSkeleton label="Loading face setup" rows={3} />}
      </> : <AttendanceDashboard items={items} requests={requests} onSaved={refreshRequests} />}
    {requestError && <EmptyState title="Student requests unavailable" description={requestError} actionLabel="Retry" onAction={() => void loadRequests()} />}

  </div>;
}
