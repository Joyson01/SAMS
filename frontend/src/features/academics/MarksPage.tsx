import { PageSkeleton } from '../../components/ui/Skeleton';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { Button, EmptyState, Feedback, Modal } from '../../components/ui';
import { academicControl } from './EventsPage';

const kinds = [
  'Class Test 1',
  'Class Test 2',
  'Unit Test',
  'Internal Assessment',
  'Practical Examination',
  'Mid-Term Examination',
  'Final Examination',
  'Assignment',
];
type Assessment = {
  id: string;
  title: string;
  class_name: string;
  division: string;
  subject: string;
  subject_id: string;
  academic_year: string;
  kind: string;
  maximum: number;
  weight: number;
  status: string;
  version: number;
  published_at: string | null;
};
type Mark = { student_id: string; status: string; score: number | null; grade: string; remarks: string };
type StudentMark = Assessment & Mark;
type Row = Mark & { name: string; roll: string };
type Section = {
  id: string;
  name: string;
  division: string;
  academic_year: string;
  subjects: { id: string; name: string }[];
};
type Audit = {
  id: string;
  actor: string;
  action: string;
  student_id: string | null;
  before: Mark | null;
  after: Mark | null;
  created_at: string;
};
const percentage = (rows: StudentMark[]) => {
  const included = rows.filter((r) => r.status === 'SCORED' || r.status === 'ABSENT');
  const weight = included.reduce((s, r) => s + r.weight, 0);
  return weight
    ? included.reduce((s, r) => s + (((r.score ?? 0) * 100) / r.maximum) * r.weight, 0) / weight
    : null;
};
const pct = (n: number | null) => (n === null ? '—' : n.toFixed(1) + '%');
function useMine() {
  const [rows, setRows] = useState<StudentMark[]>(),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    apiClient
      .get<StudentMark[]>('/assessments/mine', { signal: controller.signal })
      .then((r) => setRows(r.data))
      .catch((e) => {
        if (!controller.signal.aborted) setError(formatApiErrorMessage(e, 'Unable to load marks.'));
      });
    return () => controller.abort();
  }, [attempt]);
  return { rows, error, retry: () => setAttempt((x) => x + 1) };
}

export function StudentMarksOverview({ onOpen }: { onOpen?: () => void }) {
  const { rows, error, retry } = useMine();
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between">
        <h2 className="font-semibold">Published marks</h2>
        {onOpen && (
          <Button size="sm" variant="ghost" onClick={onOpen}>
            View marks
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert">
          {error}{' '}
          <button className="underline" onClick={retry}>
            Retry
          </button>
        </p>
      ) : !rows ? (
        <PageSkeleton label="Loading marks" rows={3} />
      ) : rows.length ? (
        <>
          <p className="mt-2 text-2xl font-semibold">{pct(percentage(rows))}</p>
          <p className="text-sm text-text-muted">
            Overall · {rows[0].subject} was updated most recently.
          </p>
        </>
      ) : (
        <p className="text-sm text-text-muted">No marks published yet.</p>
      )}
    </section>
  );
}

function StudentResults() {
  const { rows, error, retry } = useMine(),
    [year, setYear] = useState(''),
    [exam, setExam] = useState('');
  const filtered = (rows ?? []).filter(
    (r) => (!year || r.academic_year === year) && (!exam || r.kind === exam),
  );
  const groups = new Map<string, StudentMark[]>();
  for (const row of filtered) {
    const group = groups.get(row.subject_id);
    if (group) group.push(row);
    else groups.set(row.subject_id, [row]);
  }
  const bySubject = [...groups]
    .map(([id, marks]) => ({
      id,
      name: marks[0].subject,
      value: percentage(marks),
    }))
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const strongest = bySubject.find((s) => s.value !== null),
    weakest = bySubject.filter((s) => s.value !== null).at(-1);
  function download() {
    const csv = (v: unknown) => {
      const text = String(v ?? '');
      return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" : '') + text.replace(/"/g, '""') + '"';
    };
    const values = [
      [
        'Academic year',
        'Subject',
        'Assessment',
        'Type',
        'Maximum',
        'Weight',
        'Status',
        'Marks',
        'Percentage',
        'Grade',
        'Remarks',
        'Published',
      ],
      ...filtered.map((r) => [
        r.academic_year,
        r.subject,
        r.title,
        r.kind,
        r.maximum,
        r.weight,
        r.status,
        r.score,
        pct(percentage([r])),
        r.grade,
        r.remarks,
        r.published_at,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob([values.map((a) => a.map(csv).join(',')).join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'academic-report-card.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (error)
    return (
      <EmptyState title="Marks unavailable" description={error} actionLabel="Retry" onAction={retry} />
    );
  if (!rows) return <PageSkeleton label="Loading marks" rows={3} />;
  if (!rows.length)
    return (
      <EmptyState
        title="No published assessments"
        description="Your assessment results will appear here after publication."
      />
    );
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          Academic year
          <select className={academicControl} value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">All years</option>
            {[...new Set(rows.map((r) => r.academic_year))].map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label>
          Examination
          <select className={academicControl} value={exam} onChange={(e) => setExam(e.target.value)}>
            <option value="">All examinations</option>
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <Button variant="secondary" disabled={!filtered.length} onClick={download}>
          Download report card (CSV)
        </Button>
      </div>
      <section className="space-y-2 rounded-xl border border-border bg-surface p-4">
        <h2 className="font-semibold">Overall performance</h2>
        <p className="text-2xl font-semibold">{pct(percentage(filtered))}</p>
        <p className="text-sm text-text-muted">
          Each percentage uses the assessment weight. An absence counts as zero and exemptions are
          excluded.
        </p>
        {strongest && (
          <p>
            Highest-performing subject · {strongest.name} ({pct(strongest.value)})
          </p>
        )}
        {weakest && strongest && weakest.value !== strongest.value && (
          <p>
            Lowest-performing subject · {weakest.name} ({pct(weakest.value)})
          </p>
        )}
        <h3 className="pt-2 font-medium">Subject performance</h3>
        {bySubject.map((s) => (
          <div key={s.id} className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2 text-sm">
            <span>{s.name}</span>
            <span>{pct(s.value)}</span>
          </div>
        ))}
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <h2 className="font-semibold">Academic progress</h2>
        {[...filtered].reverse().map((r) => (
          <div key={r.id} className="grid gap-1 text-sm">
            <div className="flex flex-wrap justify-between gap-1">
              <span>
                {r.title} · {r.subject}
              </span>
              <span>{pct(percentage([r]))}</span>
            </div>
            <div className="h-2 rounded bg-surface-muted">
              <div
                className="h-full rounded bg-primary"
                style={{ width: (percentage([r]) ?? 0) + '%' }}
              />
            </div>
          </div>
        ))}
      </section>
      <section>
        <h2 className="mb-2 font-semibold">Published result history</h2>
        {filtered.length ? (
          filtered.map((r) => (
            <article key={r.id} className="space-y-1 border-t border-border py-3">
              <h3 className="font-medium">
                {r.subject} · {r.title}
              </h3>
              <p className="text-sm">
                {r.kind} ·{' '}
                {r.status === 'SCORED'
                  ? `${r.score} / ${r.maximum} · ${pct(percentage([r]))}`
                  : r.status.toLowerCase()}
                {r.grade && ' · Grade ' + r.grade}
              </p>
              <p className="text-xs text-text-muted">
                {r.academic_year} · Published {new Date(r.published_at!).toLocaleDateString()}
              </p>
              {r.remarks && <p className="break-words text-sm">{r.remarks}</p>}
            </article>
          ))
        ) : (
          <p>No results match these filters.</p>
        )}
      </section>
    </>
  );
}

function StaffResults({ role }: { role: string }) {
  const [items, setItems] = useState<Assessment[]>([]),
    [options, setOptions] = useState<Section[]>([]),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false),
    [section, setSection] = useState(''),
    [active, setActive] = useState<Assessment | null>(null),
    [rows, setRows] = useState<Row[]>([]),
    [version, setVersion] = useState(0),
    [issue, setIssue] = useState(''),
    [history, setHistory] = useState<Audit[] | null>(null);
  const [bulk, setBulk] = useState(''),
    [applyAll, setApplyAll] = useState(false);
  const refresh = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        apiClient.get('/assessments'),
        apiClient.get('/assessments/options'),
      ]);
      setItems(a.data);
      setOptions(b.data);
    } catch (e) {
      setError(formatApiErrorMessage(e, 'Unable to load assessments.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const selected = options.find((s) => s.id === section);
  const editable = active?.status === 'DRAFT' || role === 'ADMIN';
  async function open(a: Assessment) {
    setBusy(true);
    setIssue('');
    setError('');
    setHistory(null);
    setBulk('');
    setApplyAll(false);
    try {
      const { data } = await apiClient.get('/assessments/' + a.id);
      setVersion(data.version);
      setRows(data.rows);
      setActive({ ...a, status: data.status });
    } catch (e) {
      setError(formatApiErrorMessage(e, 'Unable to open assessment.'));
    } finally {
      setBusy(false);
    }
  }
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const f = new FormData(event.currentTarget);
    setBusy(true);
    setIssue('');
    try {
      const { data } = await apiClient.post('/assessments', {
        class_id: section,
        subject_id: f.get('subject'),
        title: f.get('title'),
        academic_year: f.get('year'),
        kind: f.get('kind'),
        maximum: f.get('maximum'),
        weight: f.get('weight') || null,
      });
      setCreating(false);
      await refresh();
      await open(data);
    } catch (e) {
      setIssue(formatApiErrorMessage(e, 'Unable to create assessment.'));
    } finally {
      setBusy(false);
    }
  }
  async function save(action: string) {
    if (!active || busy) return;
    setBusy(true);
    setIssue('');
    try {
      const { data } = await apiClient.put('/assessments/' + active.id, {
        version,
        action,
        rows: rows.map(({ student_id, status, score, grade, remarks }) => ({
          student_id,
          status,
          score,
          grade,
          remarks,
        })),
      });
      setActive({ ...active, status: data.status });
      setVersion(data.version);
      setNotice('Assessment saved.');
      setHistory(null);
      await refresh();
    } catch (e) {
      setIssue(formatApiErrorMessage(e, 'Unable to save marks.'));
    } finally {
      setBusy(false);
    }
  }
  const change = (i: number, value: Partial<Row>) =>
    setRows((old) => old.map((row, n) => (i === n ? { ...row, ...value } : row)));
  async function showHistory() {
    if (!active) return;
    try {
      setHistory((await apiClient.get('/assessments/' + active.id + '/history')).data);
    } catch (e) {
      setIssue(formatApiErrorMessage(e, 'History unavailable.'));
    }
  }
  function paste() {
    const changes = new Map<string, Partial<Row>>();
    for (const line of bulk.trim().split(/\r?\n/)) {
      const [roll, value, ...extra] = line.split('\t').map((v) => v.trim());
      if (!roll || !value || extra.length || !rows.some((r) => r.roll === roll) || changes.has(roll)) {
        setIssue('Use one known roll number and one result per line, separated by a tab.');
        return;
      }
      if (['ABSENT', 'EXEMPT'].includes(value.toUpperCase()))
        changes.set(roll, { status: value.toUpperCase(), score: null, grade: '' });
      else if (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= active!.maximum)
        changes.set(roll, { status: 'SCORED', score: Number(value) });
      else {
        setIssue('Use a score within the maximum, ABSENT or EXEMPT.');
        return;
      }
    }
    setRows((old) => old.map((r) => ({ ...r, ...changes.get(r.roll) })));
    setBulk('');
    setApplyAll(false);
    setIssue('');
  }
  return (
    <>
      <Button
        disabled={busy}
        onClick={() => {
          setCreating(true);
          setSection(options[0]?.id ?? '');
          setIssue('');
        }}
      >
        Create assessment
      </Button>
      {notice && <Feedback tone="success">{notice}</Feedback>}
      {error ? (
        <EmptyState
          title="Assessments unavailable"
          description={error}
          actionLabel="Retry"
          onAction={() => void refresh()}
        />
      ) : loading ? (
        <PageSkeleton label="Loading assessments" rows={3} />
      ) : !items.length ? (
        <EmptyState
          title="No assessments yet"
          description="Create an assessment for a class and subject to begin entering marks."
        />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface px-4">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <h2 className="font-semibold">{a.title}</h2>
                <p className="text-sm text-text-muted">
                  {a.subject} · {a.class_name} · {a.academic_year} · {a.status.toLowerCase()}
                </p>
              </div>
              <Button variant="secondary" disabled={busy} onClick={() => void open(a)}>
                Open assessment
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Modal
        isOpen={creating}
        onClose={() => {
          if (!busy) setCreating(false);
        }}
        title="Create assessment"
      >
        <form className="space-y-3" onSubmit={create}>
          {issue && (
            <p role="alert" className="text-danger">
              {issue}
            </p>
          )}
          <label className="block">
            Class and division
            <select
              required
              className={academicControl}
              value={section}
              onChange={(e) => setSection(e.target.value)}
            >
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.division}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Subject
            <select key={section} required name="subject" className={academicControl}>
              {selected?.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {!selected?.subjects.length && (
            <p className="text-sm">
              An administrator must assign a subject to this class before creating an assessment.
            </p>
          )}
          <label className="block">
            Academic year
            <input
              key={section}
              name="year"
              required
              maxLength={32}
              defaultValue={selected?.academic_year}
              className={academicControl}
            />
          </label>
          <label className="block">
            Assessment type
            <select name="kind" className={academicControl}>
              {kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label className="block">
            Assessment title
            <input name="title" required maxLength={128} className={academicControl} />
          </label>
          <label className="block">
            Maximum marks
            <input
              name="maximum"
              type="number"
              min=".01"
              max="9999999.99"
              step=".01"
              required
              className={academicControl}
            />
          </label>
          <label className="block">
            Weight (defaults to maximum marks)
            <input
              name="weight"
              type="number"
              min=".01"
              max="9999999.99"
              step=".01"
              className={academicControl}
            />
          </label>
          <Button type="submit" disabled={busy || !selected?.subjects.length}>
            Create draft
          </Button>
        </form>
      </Modal>
      <Modal
        isOpen={!!active}
        onClose={() => {
          if (!busy) setActive(null);
        }}
        title={active?.title || 'Assessment'}
        subtitle={
          active
            ? `${active.subject} · ${active.class_name} · Maximum ${active.maximum} · ${active.status.toLowerCase()}`
            : ''
        }
        maxWidth="2xl"
      >
        {active && (
          <div className="space-y-4">
            {issue && (
              <p role="alert" className="text-danger">
                {issue}
              </p>
            )}
            {notice && (
              <p role="status" className="text-success">
                {notice}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {editable && (
                <Button variant="secondary" onClick={() => setApplyAll(!applyAll)}>
                  Bulk entry
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => (history ? setHistory(null) : void showHistory())}
              >
                {history ? 'Hide history' : 'View change history'}
              </Button>
            </div>
            {applyAll && editable && (
              <div>
                <label>
                  Paste roll number and result in two tab-separated columns
                  <textarea
                    className={academicControl}
                    value={bulk}
                    onChange={(e) => setBulk(e.target.value)}
                  />
                </label>
                <Button variant="secondary" disabled={!bulk.trim()} onClick={paste}>
                  Apply to form
                </Button>
              </div>
            )}
            {history && (
              <ul className="max-h-56 space-y-2 overflow-auto rounded-lg border border-border p-3 text-sm">
                {history.map((h) => (
                  <li key={h.id}>
                    {new Date(h.created_at).toLocaleString()} · {h.actor} · {h.action}
                    {h.student_id &&
                      ' · ' + (rows.find((r) => r.student_id === h.student_id)?.name ?? 'Student')}
                    {h.before && h.after && (
                      <div className="text-xs text-text-muted">
                        {[h.before, h.after]
                          .map((v) =>
                            [v.status, v.score, v.grade, v.remarks]
                              .filter((x) => x !== null && x !== undefined && x !== '')
                              .join(' · '),
                          )
                          .join(' → ')}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {rows.map((r, i) => (
              <fieldset
                key={r.student_id}
                disabled={!editable || busy}
                className="space-y-2 rounded-xl border border-border p-3"
              >
                <legend className="px-1 font-medium">
                  {r.roll} · {r.name}
                </legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label>
                    Result
                    <select
                      className={academicControl}
                      value={r.status}
                      onChange={(e) =>
                        change(i, {
                          status: e.target.value,
                          score: e.target.value === 'SCORED' ? r.score : null,
                          grade: e.target.value === 'SCORED' ? r.grade : '',
                        })
                      }
                    >
                      {['UNENTERED', 'SCORED', 'ABSENT', 'EXEMPT'].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Marks
                    <input
                      className={academicControl}
                      type="number"
                      min="0"
                      step=".01"
                      max={active.maximum}
                      disabled={r.status === 'ABSENT' || r.status === 'EXEMPT'}
                      value={r.score ?? ''}
                      onChange={(e) =>
                        change(i, {
                          score: e.target.value === '' ? null : Number(e.target.value),
                          status: e.target.value === '' ? 'UNENTERED' : 'SCORED',
                        })
                      }
                    />
                  </label>
                  <label>
                    Grade
                    <input
                      className={academicControl}
                      maxLength={20}
                      value={r.grade}
                      disabled={r.status !== 'SCORED'}
                      onChange={(e) => change(i, { grade: e.target.value })}
                    />
                  </label>
                </div>
                <label className="block">
                  Teacher remarks
                  <input
                    className={academicControl}
                    maxLength={500}
                    value={r.remarks}
                    onChange={(e) => change(i, { remarks: e.target.value })}
                  />
                </label>
              </fieldset>
            ))}
            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void save('save')}>
                  {active.status === 'PUBLISHED' ? 'Save correction' : 'Save marks'}
                </Button>
                {active.status === 'DRAFT' && (
                  <Button variant="secondary" disabled={busy} onClick={() => void save('submit')}>
                    Submit for publication
                  </Button>
                )}
                {role === 'ADMIN' && active.status !== 'PUBLISHED' && (
                  <Button disabled={busy} onClick={() => void save('publish')}>
                    Publish marks
                  </Button>
                )}
                {role === 'ADMIN' && active.status === 'SUBMITTED' && (
                  <Button variant="secondary" disabled={busy} onClick={() => void save('return')}>
                    Return to draft
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}

export function MarksPage({ role }: { role: string }) {
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <h1 className="text-2xl font-semibold">{role === 'STUDENT' ? 'My marks' : 'Assessment marks'}</h1>
      {role === 'STUDENT' ? <StudentResults /> : <StaffResults role={role} />}
    </div>
  );
}
