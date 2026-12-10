import { useEffect, useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Copy, ShieldQuestion } from 'lucide-react';
import { Button, Modal } from '../../components/ui';

/** Server capture-time check for one photo or video (backend/app/services/media_verification.py). */
export interface CaptureVerification {
  status: 'VERIFIED' | 'TIME_MISMATCH' | 'DATE_MISMATCH' | 'METADATA_UNAVAILABLE' | 'TIMEZONE_UNCERTAIN' | 'METADATA_INCONSISTENT' | 'LIVE_CAPTURE';
  session: { date: string; start: string; end: string; timezone: string };
  tolerance_minutes: number;
  captured_at: string | null;
  capture_source: string | null;
  timezone_assumed: boolean;
  difference_minutes: number;
  message: string;
  notes: string[];
  edited?: boolean;
}

export interface MediaReuse { kind: 'SAME_SESSION' | 'OTHER_SESSION'; match: string; session: string | null; used_at: string | null }

export interface MediaEvidence {
  filename: string;
  capture_method: string;
  verification: CaptureVerification;
  reuse: MediaReuse[];
  metadata: { device?: string | null; software?: string | null; gps_present?: boolean; format?: string | null };
  needs_override: boolean;
  media_ref?: string | null;
  override_reason?: string | null;
}

export const MIN_OVERRIDE_REASON = 10;

const LABELS: Record<CaptureVerification['status'], string> = {
  VERIFIED: 'Verified',
  TIME_MISMATCH: 'Time mismatch',
  DATE_MISMATCH: 'Date mismatch',
  METADATA_UNAVAILABLE: 'Metadata unavailable',
  TIMEZONE_UNCERTAIN: 'Timezone uncertain',
  METADATA_INCONSISTENT: 'Metadata inconsistent',
  LIVE_CAPTURE: 'Live capture',
};

function tone(evidence: MediaEvidence) {
  const status = evidence.verification.status;
  if (evidence.needs_override && (status === 'VERIFIED' || status === 'LIVE_CAPTURE')) return 'warning';
  if (status === 'VERIFIED' || status === 'LIVE_CAPTURE') return 'success';
  if (status === 'TIMEZONE_UNCERTAIN' || status === 'METADATA_UNAVAILABLE') return 'warning';
  return 'danger';
}

export function verificationLabel(evidence: MediaEvidence) {
  const label = LABELS[evidence.verification.status] ?? evidence.verification.status;
  if (evidence.reuse.some(item => item.kind === 'OTHER_SESSION')) return label + ' · used in another session';
  if (evidence.verification.edited) return label + ' · edited file';
  return label;
}

const toneClasses = {
  success: 'border-success-border bg-success-soft text-success',
  warning: 'border-warning-border bg-warning-soft text-warning',
  danger: 'border-danger-border bg-danger-soft text-danger',
};

export function VerificationBadge({ evidence }: { evidence: MediaEvidence }) {
  const kind = tone(evidence);
  const Icon = kind === 'success' ? CheckCircle2 : kind === 'warning' ? ShieldQuestion : AlertTriangle;
  return <span className={`inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${toneClasses[kind]}`}>
    <Icon size={14} aria-hidden="true" />{verificationLabel(evidence)}
  </span>;
}

function formatWhen(iso: string | null, timeZone: string, withDate = true) {
  if (!iso) return 'Not available';
  return new Intl.DateTimeFormat(undefined, {
    timeZone, ...(withDate ? { day: 'numeric', month: 'long', year: 'numeric' } : {}), hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso));
}

function sessionWindow(v: CaptureVerification) {
  return `${formatWhen(v.session.start, v.session.timezone)} – ${formatWhen(v.session.end, v.session.timezone, false)}`;
}

/** Shown when uploaded media does not match its lecture session. Nothing is used until the teacher decides. */
export function VerificationWarningDialog({
  items, open, busy, error, canChangeSession = true, onCancel, onReplace, onChangeSession, onOverride, onClose,
}: {
  items: MediaEvidence[];
  open: boolean;
  busy?: boolean;
  error?: string;
  canChangeSession?: boolean;
  onCancel: () => void;
  onReplace: () => void;
  onChangeSession?: () => void;
  onOverride: (reason: string) => void;
  onClose: () => void;
}) {
  const [requesting, setRequesting] = useState(false);
  const [reason, setReason] = useState('');
  const reasonId = useId();
  const hintId = useId();
  useEffect(() => { if (open) { setRequesting(false); setReason(items.find(item => item.override_reason)?.override_reason ?? ''); } }, [open, items]);
  const flagged = items.filter(item => item.needs_override);
  const ready = reason.trim().length >= MIN_OVERRIDE_REASON;

  return <Modal isOpen={open} onClose={onClose} maxWidth="xl" title="Attendance verification warning"
    subtitle="The capture date or time of this media does not clearly match the selected lecture session."
    footer={requesting
      ? <>
        <Button variant="ghost" onClick={() => setRequesting(false)} disabled={busy}>Back</Button>
        <Button onClick={() => onOverride(reason.trim())} disabled={busy || !ready} loading={busy}>Use with this reason</Button>
      </>
      : <>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel upload</Button>
        <Button variant="secondary" onClick={onReplace} disabled={busy}>Upload different file</Button>
        {onChangeSession && canChangeSession && <Button variant="secondary" onClick={onChangeSession} disabled={busy}>Select different session</Button>}
        <Button onClick={() => setRequesting(true)} disabled={busy}>Request override</Button>
      </>}>
    <div className="space-y-4 text-sm">
      {flagged.map((item, index) => {
        const v = item.verification;
        const otherSession = item.reuse.filter(entry => entry.kind === 'OTHER_SESSION');
        return <section key={(item.media_ref ?? item.filename) + index} aria-label={item.filename} className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-all font-semibold">{item.filename}</p>
            <VerificationBadge evidence={item} />
          </div>
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
            <dt className="text-text-muted">Scheduled session</dt><dd>{sessionWindow(v)}</dd>
            <dt className="text-text-muted">Detected capture</dt>
            <dd>{formatWhen(v.captured_at, v.session.timezone)}{v.capture_source ? <span className="text-text-muted"> · {v.capture_source}</span> : null}</dd>
            <dt className="text-text-muted">Status</dt><dd className="font-medium">{LABELS[v.status]}</dd>
            {v.message && <><dt className="text-text-muted">Details</dt><dd>{v.message}</dd></>}
            {(item.metadata.device || item.metadata.software) && <><dt className="text-text-muted">{item.metadata.device ? 'Device' : 'Software'}</dt>
              <dd>{[item.metadata.device, item.metadata.software].filter(Boolean).join(' · ')}</dd></>}
          </dl>
          {v.notes.map(note => <p key={note} className="flex gap-2 text-warning"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{note}</p>)}
          {otherSession.length > 0 && <div className="flex gap-2 text-danger"><Copy size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>{otherSession[0].match === 'SIMILAR_IMAGE' ? 'A very similar image was' : 'This file was'} already used for {otherSession.map(entry => entry.session ?? 'another session').join('; ')}.</p></div>}
        </section>;
      })}
      <p className="flex gap-2 text-xs text-text-muted"><Clock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        Capture times come from the file and can be edited or removed, so a match is evidence, not proof. Tolerance: {flagged[0]?.verification.tolerance_minutes ?? 5} minutes before and after the session.</p>
      {requesting && <div className="space-y-2 border-t border-border pt-3">
        <label htmlFor={reasonId} className="block font-semibold">Why should this media count for this session?</label>
        <textarea id={reasonId} aria-describedby={hintId} rows={3} maxLength={1000} value={reason} disabled={busy}
          onChange={event => setReason(event.target.value)}
          className="block w-full rounded-lg border border-border bg-surface-muted px-3 py-2 text-base sm:text-sm" />
        <p id={hintId} className="text-xs text-text-muted">At least {MIN_OVERRIDE_REASON} characters. Your name, the session, the file's metadata, the server time and this reason are saved in the audit log.</p>
      </div>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  </Modal>;
}
