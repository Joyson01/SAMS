import { PageSkeleton } from '../../components/ui/Skeleton';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ClipboardList, ScanFace } from 'lucide-react';
import { Button, EmptyState, Modal, Skeleton, StatusBadge } from '../../components/ui';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { formatCalendarDate } from '../../utils/formatDate';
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

function downloadAttendance(items: AttendanceItem[]) {
  const escapeCell = (value: string) => {
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const rows = [
    ['Date', 'Start', 'End', 'Subject', 'Status'],
    ...items.map(row => [formatCalendarDate(row.date), row.start_time || '', row.end_time || '', row.subject, row.status]),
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
  const subjects = useMemo(() =>
    [...new Set(items.map(row => attendanceSubject(row.subject_name || row.subject)))].sort(), [items]);
  const datesValid = !from || !to || from <= to;
  const filtered = useMemo(() => datesValid ? items.filter(row =>
    (!subject || attendanceSubject(row.subject_name || row.subject) === subject) && (!from || row.date >= from) && (!to || row.date <= to)
  ) : noAttendance, [datesValid, from, items, subject, to]);
  const attended = filtered.filter(row => presenceStatuses.has(row.status)).length;
  const total = filtered.length;
  const percentage = total ? (attended * 100 / total).toFixed(1) : '0';
  const targetPercent = Number(target);
  const targetValid = Number.isInteger(targetPercent) && targetPercent >= 1 && targetPercent <= 100;
  const needed = targetPercent < 100
    ? Math.max(0, Math.ceil((targetPercent * total - 100 * attended) / (100 - targetPercent)))
    : null;

  if (!items.length) {
    return <EmptyState title="No attendance recorded yet" description="Your attendance history will appear after your first recorded session." />;
  }

  return <>
    <section className="space-y-5 rounded-xl border border-border bg-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Attendance overview</h2>
        <Button variant="secondary" disabled={!total} onClick={() => downloadAttendance(filtered)}>Download CSV</Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-sm font-medium">Subject
          <select className={fieldClass} value={subject} onChange={event => setSubject(event.target.value)}>
            <option value="">All subjects</option>
            {subjects.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <AttendanceDateInput label="From" value={from} onChange={setFrom} optional />
        <AttendanceDateInput label="To" value={to} onChange={setTo} optional />
      </div>
      {!datesValid && <p role="alert" className="text-sm text-danger">Choose an end date on or after the start date.</p>}
      {datesValid && total === 0 && <p className="text-sm text-text-muted">No sessions match these filters.</p>}
      {total > 0 && <>
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-medium">Attendance rate</p>
            <p className="text-2xl font-semibold tabular-nums">{percentage}%</p>
          </div>
          <div role="meter" aria-label="Attendance rate" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(percentage)}
            className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: percentage + '%' }} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[
            { label: 'Sessions attended', value: attended },
            { label: 'Absences', value: filtered.filter(row => row.status === 'ABSENT' || row.status === 'MANUAL_ABSENT').length },
            { label: 'Recorded sessions', value: total },
          ].map(metric => <div key={metric.label} className="rounded-xl bg-surface-muted p-3">
            <p className="text-xs font-medium text-text-muted">{metric.label}</p>
            <p className="mt-1 text-xl font-semibold">{metric.value}</p>
          </div>)}
        </div>
        {attended * 100 < 75 * total && (
          <p className="rounded-lg border border-warning-border bg-warning-soft p-3 text-sm font-medium text-warning">
            Attendance in this view is below 75%. Review the sessions below and request a correction if a mark is incorrect.
          </p>
        )}
        <div className="space-y-2">
          <h3 className="font-semibold">Subject-wise attendance</h3>
          {subjects.map(name => {
            const records = filtered.filter(row => attendanceSubject(row.subject_name || row.subject) === name);
            if (!records.length) return null;
            const count = records.filter(row => presenceStatuses.has(row.status)).length;
            const rate = (count * 100 / records.length).toFixed(1);
            return <div key={name} className="space-y-2 rounded-xl border border-border p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium">{name}</p>
                  <p className="mt-1 text-xs text-text-muted">{count} of {records.length} sessions attended</p>
                </div>
                <p className="shrink-0 text-base font-semibold tabular-nums">{rate}%</p>
              </div>
              <div role="meter" aria-label={name + ' attendance'} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Number(rate)} className="h-2 overflow-hidden rounded-full bg-surface-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: rate + '%' }} />
              </div>
            </div>;
          })}
        </div>
        <p className="text-xs text-text-muted">Present, late, and manual-present marks count as attendance.</p>
        <div className="space-y-2 border-t border-border pt-4">
          <label className="block max-w-40 text-sm font-medium">Attendance target (%)
            <input className={fieldClass} type="number" min="1" max="100" step="1" value={target}
              onChange={event => setTarget(event.target.value)} />
          </label>
          <p className="text-sm" aria-live="polite">
            {!targetValid ? 'Enter a whole percentage from 1 to 100.'
              : 100 * attended >= targetPercent * total ? 'You’ve reached this target.'
              : needed === null ? 'A 100% target is out of reach with the current records.'
              : `Attend the next ${needed} consecutive ${needed === 1 ? 'session' : 'sessions'} to reach this target.`}
          </p>
          <p className="text-xs text-text-muted">The estimate uses the filtered records.</p>
        </div>
      </>}
    </section>
    {total > 0 && <AttendanceHistory rows={filtered} requests={requests} onSaved={onSaved} />}
  </>;
});

const AttendanceHistory = memo(function AttendanceHistory({ rows, requests, onSaved }: {
  rows: AttendanceItem[];
  requests: RequestState | null;
  onSaved: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const windowed = rows.length > 24;
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    getItemKey: index => rows[index].id,
    estimateSize: () => 100,
    overscan: 6,
    enabled: windowed,
  });
  const visible = virtual.getVirtualItems();
  const corrections = useMemo(() => {
    const byRecord = new Map<string, NonNullable<RequestState['items'][number]>>();
    for (const request of requests?.items ?? []) {
      if (request.record_id && !byRecord.has(request.record_id)) byRecord.set(request.record_id, request);
    }
    return byRecord;
  }, [requests]);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [rows]);

  return <section className="rounded-xl border border-border bg-surface">
    <h2 className="border-b border-border p-5 font-semibold">Session history</h2>
    <div ref={scroller} tabIndex={windowed ? 0 : undefined} aria-label="Session history records"
      className={windowed ? 'max-h-[34rem] overflow-y-auto [overflow-anchor:none]' : undefined}>
      {windowed && <div aria-hidden="true" style={{ height: visible[0]?.start ?? 0 }} />}
      {(windowed ? visible.map(item => item.index) : rows.map((_, index) => index)).map(index => {
        const row = rows[index];
        return <article key={row.id} data-index={index} ref={windowed ? virtual.measureElement : undefined}
          className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5 last:border-b-0">
          <div>
            <h3 className="text-sm font-medium">{row.subject}</h3>
            <p className="text-xs text-text-muted"><time dateTime={row.date}>{formatCalendarDate(row.date)}</time>{row.start_time && row.end_time ? ' · ' + row.start_time.slice(0, 5) + '–' + row.end_time.slice(0, 5) : ''}{row.remarks ? ` · ${row.remarks}` : ''}</p>
          </div>
          <StatusBadge status={row.status} category="attendance" />
          {requests && <CorrectionForm record={row} request={corrections.get(row.id)} onSaved={onSaved} />}
        </article>;
      })}
      {windowed && <div aria-hidden="true" style={{ height: virtual.getTotalSize() - (visible.at(-1)?.end ?? 0) }} />}
    </div>
  </section>;
});

type FacePanel = 'setup' | 'check' | 'update' | 'remove';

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
  const attended = items.filter(item => presenceStatuses.has(item.status)).length;
  const absent = items.filter(item => ['ABSENT', 'MANUAL_ABSENT'].includes(item.status)).length;
  const rate = items.length ? Math.round(attended / items.length * 100) : null;
  const displayName = data?.profile?.display_name || data?.profile?.name;
  const hasFaceSamples = Boolean(requests?.existing_poses.length);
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
      {!profileView && <p className="text-sm font-medium text-primary [overflow-wrap:anywhere]">{displayName ? [displayName, data?.profile?.class_name, data?.profile?.section, data?.profile?.status].filter(Boolean).join(' · ') : 'Student portal'}</p>}
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-3xl">{profileView ? 'My profile' : 'My attendance'}</h1>
      {profileView && data?.profile && <p className="mt-2 text-sm text-text-muted">Sign-in ID · {data.profile.student_id}{data.profile.academic_year_range && ' · Cohort ' + data.profile.academic_year_range}</p>}
      {!profileView && linked && <dl className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
        {[
          { label: 'Attendance', value: rate === null ? '—' : rate + '%' },
          { label: 'Attended', value: attended },
          { label: 'Absent', value: absent },
        ].map(metric => <div key={metric.label} className="min-w-0 rounded-xl border border-border bg-surface px-2 py-3 sm:p-4">
          <dt className="text-xs font-medium text-text-muted sm:text-sm">{metric.label}</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">{metric.value}</dd>
        </div>)}
      </dl>}
    </header>
    {error ? <EmptyState title="Student record unavailable" description={error} actionLabel="Retry" onAction={() => void load()} />
      : !data ? <div role="status"><span className="sr-only">Loading student record…</span><Skeleton className="h-48" /></div>
      : !data.linked ? <EmptyState title="Connect your student record" description="Ask your administrator to link your account using your roll number and student code." />
      : profileView ? <>
        <StudentProfileCard onSaved={()=>void load()}/>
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
                variant={facePanel === id || (!hasFaceSamples && id === 'setup') ? 'primary' : 'secondary'}
                onClick={() => setFacePanel(current => current === id ? null : id)}>{title}</Button>
            ))}
          </div>
          <Modal isOpen={!!facePanel} onClose={()=>{if(!removing)setFacePanel(null);}} title={facePanel==='remove'?'Remove your face data?':facePanel==='setup'?'Guided face registration':facePanel==='check'?'Test recognition':'Request face update'} maxWidth="2xl">
            {facePanel==='remove' && <div className="space-y-3"><p>Your saved templates will be deleted and consent withdrawn. Your teacher can continue marking attendance manually.</p>{removalError && <p role="alert">{removalError}</p>}<Button variant="danger" loading={removing} onClick={async()=>{setRemoving(true);setRemovalError('');try{await apiClient.delete('/student-profiles/me/biometric');await loadRequests();setFacePanel(null);}catch(e){setRemovalError(formatApiErrorMessage(e,'Unable to remove face data.'));}finally{setRemoving(false);}}}>Remove face data</Button></div>}
            {facePanel === 'setup' && <FaceRequests state={requests} onSaved={() => void loadRequests()} />}
            {facePanel === 'check' && <FaceMatchPanel />}
            {facePanel === 'update' && <FaceUpdateForm state={requests} onSaved={() => void loadRequests()} />}
          </Modal>
        </section>}
        {!requests && !requestError && <PageSkeleton label="Loading face setup" rows={3} />}
      </> : <>
        {!items.length && <section className="flex items-start gap-4 rounded-2xl border border-border bg-surface p-5">
          <ClipboardList className="mt-0.5 shrink-0 text-primary" size={24} />
          <div><h2 className="font-semibold">No attendance recorded yet</h2>
            <p className="mt-1 text-sm text-text-muted">Your attendance will appear here after a teacher records your first session.</p></div>
        </section>}
        <PeriodCalendar records={items} />
        {items.length > 0 && <AttendanceDashboard items={items} requests={requests} onSaved={refreshRequests} />}
      </>}
    {requestError && <EmptyState title="Student requests unavailable" description={requestError} actionLabel="Retry" onAction={() => void loadRequests()} />}

  </div>;
}
