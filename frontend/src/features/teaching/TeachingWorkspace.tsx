import { useState, useEffect, type FormEvent } from "react";
import { CalendarDays, ClipboardList } from "lucide-react";
import { apiClient } from "../../services/api";
import { formatApiErrorMessage } from "../../utils/apiError";
import { Button, Modal } from "../../components/ui";
import { createSession } from "../../services/attendanceApi";
import { UpcomingEvents } from "../academics/EventsPage";

type Navigate = { onNavigate: (tab: string) => void };
type Lecture = {
  slot_id: string;
  day: string;
  class_id: string;
  class_name: string;
  division: string;
  subject: string;
  subject_id: string | null;
  period: number;
  room: string | null;
  start: string;
  end: string;
  status: string;
  attendance: string;
  session_id: string | null;
  log_status: string;
  reason: string;
  substitute: boolean;
};
type Log = Pick<
  Lecture,
  "slot_id" | "day" | "class_name" | "division" | "subject" | "period"
> & {
  id: string;
  teacher_name?: string;
  chapter: string;
  topic: string;
  objectives: string;
  method: string;
  homework: string;
  remarks: string;
  completed: boolean;
  status: string;
  review_note: string;
  revision: number;
};
type Summary = {
  today: string;
  timezone: string;
  lectures: Lecture[];
  recent: Log[];
  total: number;
  completed: number;
  pending_attendance: number;
  pending_logbook: number;
  next: Lecture | null;
};
type Schedule = { today: string; timezone: string; lectures: Lecture[] };
type Teacher = { id: string; class_id: string; name: string };
type Slot = {
  id: string;
  class_id: string;
  teacher_id: string | null;
  label: string;
};
const panel = "rounded-xl border border-border bg-surface p-4 sm:p-5";
const field =
  "mt-1 block w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-text";
const link =
  "min-h-11 rounded-md px-2 text-sm font-semibold text-primary hover:underline";
const status = (value: string) => value.toLowerCase().replace(/_/g, " ");

function useResource<T>(url: string) {
  const [result, setResult] = useState<T | null>(null),
    [error, setError] = useState(""),
    [generation, setGeneration] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setResult(null);
    apiClient
      .get<T>(url, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(
            formatApiErrorMessage(cause, "Unable to load this information."),
          );
      });
    return () => controller.abort();
  }, [url, generation]);
  return { result, error, reload: () => setGeneration((n) => n + 1) };
}

function Feedback({ error, reload }: { error: string; reload: () => void }) {
  return error ? (
    <p role="alert" className={panel}>
      {error}{" "}
      <button className={link} onClick={reload}>
        Retry
      </button>
    </p>
  ) : (
    <p role="status" className={panel}>
      Loading…
    </p>
  );
}

const textFields = [
  ["chapter", "Chapter"],
  ["topic", "Topic taught"],
  ["objectives", "Learning objectives"],
  ["method", "Teaching method"],
  ["homework", "Homework assigned"],
  ["remarks", "Remarks"],
] as const;
type TextKey = (typeof textFields)[number][0];

function EntryEditor({
  item,
  old,
  onClose,
  onSave,
}: {
  item: Pick<
    Lecture,
    "day" | "slot_id" | "subject" | "period" | "class_name" | "division"
  >;
  old?: Log;
  onClose: () => void;
  onSave: () => void;
}) {
  const [form, setForm] = useState<Record<TextKey, string>>({
    chapter: old?.chapter ?? "",
    topic: old?.topic ?? "",
    objectives: old?.objectives ?? "",
    method: old?.method ?? "",
    homework: old?.homework ?? "",
    remarks: old?.remarks ?? "",
  });
  const [completed, setCompleted] = useState(old?.completed ?? false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const submit =
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "submit";
    setBusy(true);
    setError("");
    try {
      await apiClient.put(
        "/teaching/logbook/" + item.slot_id + "/" + item.day,
        { ...form, completed, submit, revision: old?.revision ?? 0 },
      );
      onSave();
      onClose();
    } catch (cause) {
      setError(formatApiErrorMessage(cause, "Unable to save your entry."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal isOpen onClose={onClose} title="Teaching logbook entry">
      <form onSubmit={save} className="space-y-3">
        <p className="text-sm text-text-muted">
          {item.day} · Period {item.period} · {item.class_name} /{" "}
          {item.division} · {item.subject}
        </p>
        {old?.review_note && (
          <p className={panel}>Reviewer feedback · {old.review_note}</p>
        )}
        {textFields.map(([key, label]) => (
          <label key={key} className="block text-sm font-medium">
            {label}
            <textarea
              className={field}
              value={form[key]}
              rows={key === "topic" ? 3 : 2}
              maxLength={
                key === "chapter" ? 200 : key === "method" ? 1000 : 2000
              }
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </label>
        ))}
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={completed}
            onChange={(e) => setCompleted(e.target.checked)}
          />
          Lecture completed
        </label>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            value="draft"
            variant="secondary"
            disabled={busy}
          >
            Save draft
          </Button>
          <Button type="submit" value="submit" disabled={busy}>
            Submit entry
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Roster({
  lecture,
  onClose,
}: {
  lecture: Lecture;
  onClose: () => void;
}) {
  const { result, error, reload } = useResource<
    { id: string; roll_number: string; first_name: string; last_name: string }[]
  >("/teaching/roster/" + lecture.slot_id + "?day=" + lecture.day);
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={lecture.class_name + " / " + lecture.division}
    >
      <p className="mb-3">
        {lecture.subject} · Period {lecture.period} · {lecture.start}–
        {lecture.end}
      </p>
      <h3 className="font-semibold">Student list</h3>
      {!result ? (
        <Feedback error={error} reload={reload} />
      ) : result.length ? (
        <ul className="divide-y divide-border">
          {result.map((s) => (
            <li key={s.id} className="py-2">
              {s.roll_number} · {s.first_name} {s.last_name}
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-3 text-text-muted">
          No active students on this roster.
        </p>
      )}
    </Modal>
  );
}

function ScheduleList({
  lectures,
  onNavigate,
  reload,
}: { lectures: Lecture[]; reload: () => void } & Navigate) {
  const [roster, setRoster] = useState<Lecture | null>(null),
    [editor, setEditor] = useState<Lecture | null>(null);
  const [mark, setMark] = useState<Lecture | null>(null),
    [room, setRoom] = useState(""),
    [issue, setIssue] = useState(""),
    [busy, setBusy] = useState(false);
  async function openAttendance(e: FormEvent) {
    e.preventDefault();
    if (!mark || busy) return;
    setBusy(true);
    setIssue("");
    try {
      const sessionId =
        mark.session_id ??
        (
          await createSession({
            timetable_entry_id: mark.slot_id,
            subject_id: mark.subject_id ?? undefined,
            class_id: mark.class_id,
            class_name: mark.class_name,
            subject: mark.subject,
            room: room.trim(),
            scheduled_date: mark.day,
            start_time: mark.start,
            end_time: mark.end,
            attendance_mode: "MANUAL",
            session_code: "LECT-" + mark.slot_id + "-" + mark.day,
          })
        ).id;
      window.location.assign(
        "/?page=attendance&session_id=" + encodeURIComponent(sessionId),
      );
    } catch (cause) {
      setIssue(
        formatApiErrorMessage(cause, "Unable to open this attendance session."),
      );
      setBusy(false);
    }
  }
  return (
    <>
      {!lectures.length ? (
        <p className="py-4 text-text-muted">
          No assigned lectures in this period.
        </p>
      ) : (
        <ol className="divide-y divide-border">
          {lectures.map((l) => {
            const canLog = !["HOLIDAY", "CANCELLED", "UPCOMING"].includes(
              l.status,
            );
            return (
              <li
                key={l.day + l.slot_id}
                className={
                  "py-4 " +
                  (l.status === "CURRENT"
                    ? "border-l-4 border-primary pl-3"
                    : "")
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{l.subject}</strong>
                  <span className="rounded bg-surface-muted px-2 py-1 text-xs font-semibold capitalize">
                    {status(l.status)}
                  </span>
                </div>
                <p className="mt-1 text-sm">
                  {l.day} · Period {l.period} · {l.start}–{l.end} ·{" "}
                  {l.class_name} / {l.division}
                  {l.room ? " · " + l.room : ""}
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  Attendance {status(l.attendance)} · Logbook{" "}
                  {status(l.log_status)}
                  {l.substitute ? " · Substitute lecture" : ""}
                  {l.reason ? " · " + l.reason : ""}
                </p>
                <div className="flex flex-wrap">
                  <button className={link} onClick={() => setRoster(l)}>
                    View class &amp; student list
                  </button>
                  {!["HOLIDAY", "CANCELLED"].includes(l.status) && (
                    <button
                      className={link}
                      onClick={() => {
                        setMark(l);
                        setRoom(l.room ?? "");
                        setIssue("");
                      }}
                    >
                      Mark attendance
                    </button>
                  )}
                  {canLog && l.log_status === "MISSING" && (
                    <button className={link} onClick={() => setEditor(l)}>
                      Add logbook entry
                    </button>
                  )}
                  {l.log_status !== "MISSING" && (
                    <button
                      className={link}
                      onClick={() => onNavigate("teacher-logbook")}
                    >
                      View logbook entry
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {mark && (
        <Modal isOpen onClose={() => setMark(null)} title="Mark attendance">
          <form onSubmit={openAttendance} className="space-y-3">
            <p>
              {mark.day} · {mark.subject} · {mark.class_name} / {mark.division}{" "}
              · {mark.start}
            </p>
            {!mark.session_id && (
              <label className="block">
                Classroom
                <input
                  required
                  maxLength={32}
                  value={room}
                  className={field}
                  onChange={(e) => setRoom(e.target.value)}
                />
              </label>
            )}
            {issue && <p role="alert">{issue}</p>}
            <Button type="submit" disabled={busy}>
              {mark.session_id
                ? "Open attendance session"
                : "Create attendance session"}
            </Button>
          </form>
        </Modal>
      )}
      {editor && (
        <EntryEditor
          item={editor}
          onClose={() => setEditor(null)}
          onSave={reload}
        />
      )}
      {roster && <Roster lecture={roster} onClose={() => setRoster(null)} />}
    </>
  );
}

function LogDetails({ entry }: { entry: Log }) {
  return (
    <details className="py-3">
      <summary className="cursor-pointer font-semibold">
        {entry.day} · Period {entry.period} · {entry.class_name} /{" "}
        {entry.division} · {entry.subject}{" "}
        <span className="text-sm text-text-muted">
          ({status(entry.status)})
        </span>
      </summary>
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        {textFields.map(([k, label]) => (
          <div key={k}>
            <dt className="text-text-muted">{label}</dt>
            <dd className="whitespace-pre-wrap break-words">
              {entry[k] || "—"}
            </dd>
          </div>
        ))}
        <div>
          <dt className="text-text-muted">Completion</dt>
          <dd>{entry.completed ? "Completed" : "Incomplete"}</dd>
        </div>
        {entry.teacher_name && (
          <div>
            <dt>Teacher</dt>
            <dd>{entry.teacher_name}</dd>
          </div>
        )}
        {entry.review_note && (
          <div>
            <dt>Review note</dt>
            <dd>{entry.review_note}</dd>
          </div>
        )}
      </dl>
    </details>
  );
}

export function TeacherDashboard({ onNavigate }: Navigate) {
  const {
    result: d,
    error,
    reload,
  } = useResource<Summary>("/teaching/dashboard");
  const marks = useResource<{ pending_submissions: number }>(
    "/assessments/summary",
  );
  if (!d) return <Feedback error={error} reload={reload} />;
  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-text-muted">
          <time dateTime={d.today}>
            {new Date(d.today + "T12:00:00").toLocaleDateString("en-US", {
              weekday: "long", year: "numeric", month: "long", day: "numeric",
            })}
          </time>
        </p>
        <h1 className="text-2xl font-semibold">Teaching dashboard</h1>
      </header>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-label="Today at a glance">
        {([
          ["Lectures today", d.total, "teacher-timetable", false],
          ["Completed lectures", d.completed, "teacher-timetable", false],
          ["Pending lectures", d.total - d.completed, "teacher-timetable", true],
          ["Pending attendance today", d.pending_attendance, "attendance", true],
          ["Pending logbooks · 7 days", d.pending_logbook, "teacher-logbook", true],
          ["Pending marks submissions", marks.result?.pending_submissions ?? "—", "marks", true],
        ] as const).map(([label, value, target, pending]) => {
          const needsWork = pending && typeof value === "number" && value > 0;
          return (
            <li key={label}>
              <button
                type="button"
                onClick={() => onNavigate(target)}
                className={
                  "group h-full w-full rounded-xl border bg-surface p-4 text-left transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:p-5 " +
                  (needsWork ? "border-warning-border" : "border-border")
                }
              >
                <span className="block text-sm text-text-muted">{label}</span>
                <span className={"mt-1 block text-2xl font-semibold tabular-nums " + (needsWork ? "text-warning" : "")}>
                  {value}
                </span>
                <span className="mt-1 block text-xs text-text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  Open →
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {marks.error && <Feedback error={marks.error} reload={marks.reload} />}
      <section className={panel}>
        <h2 className="font-semibold">Next scheduled lecture</h2>
        <p>
          {d.next
            ? d.next.start + " · " + d.next.subject + " · " + d.next.class_name
            : "No further lectures scheduled today."}
        </p>
      </section>
      <section className={panel}>
        <h2 className="flex gap-2 font-semibold">
          <CalendarDays size={19} />
          Today’s timetable
        </h2>
        <ScheduleList
          lectures={d.lectures}
          onNavigate={onNavigate}
          reload={reload}
        />
      </section>
      <section className={panel}>
        <h2 className="flex gap-2 font-semibold">
          <ClipboardList size={19} />
          Last 7 days’ logbook details
        </h2>
        {d.recent.length ? (
          d.recent.map((e) => <LogDetails entry={e} key={e.id} />)
        ) : (
          <p className="py-3 text-text-muted">
            No entries in the last seven days.
          </p>
        )}
        <button className={link} onClick={() => onNavigate("teacher-logbook")}>
          View full logbook
        </button>
      </section>
      <UpcomingEvents onOpen={() => onNavigate("events")} />
    </div>
  );
}

export function TeacherTimetable({ onNavigate }: Navigate) {
  const [start, setStart] = useState(""),
    [days, setDays] = useState("1");
  const { result, error, reload } = useResource<Schedule>(
    "/teaching/schedule?days=" + days + (start ? "&start=" + start : ""),
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">My timetable</h1>
      <div className="flex flex-wrap gap-3">
        <label>
          Starting date
          <input
            className={field}
            type="date"
            value={start || result?.today || ""}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          View
          <select
            aria-label="Timetable view"
            className={field}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          >
            <option value="1">Daily</option>
            <option value="7">Week from selected date</option>
          </select>
        </label>
      </div>
      <section className={panel}>
        {result ? (
          <ScheduleList
            lectures={result.lectures}
            onNavigate={onNavigate}
            reload={reload}
          />
        ) : (
          <Feedback error={error} reload={reload} />
        )}
      </section>
    </div>
  );
}

function LogBrowser({ admin = false }: { admin?: boolean }) {
  const [filters, setFilters] = useState({
      start: "",
      end: "",
      subject: "",
      class_name: "",
      division: "",
    }),
    [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const { result, error, reload } = useResource<Log[]>(
    "/teaching/logbook?limit=51&offset=" + page * 50 + "&" + query,
  );
  const [edit, setEdit] = useState<Log | null>(null),
    [review, setReview] = useState<Log | null>(null);
  const [note, setNote] = useState(""),
    [issue, setIssue] = useState(""),
    [busy, setBusy] = useState(false);
  async function decide(decision: string) {
    if (!review || busy) return;
    setBusy(true);
    setIssue("");
    try {
      await apiClient.post("/teaching/review/" + review.id, {
        decision,
        note,
        revision: review.revision,
      });
      setReview(null);
      reload();
    } catch (cause) {
      setIssue(formatApiErrorMessage(cause, "Review could not be saved."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={panel}>
      <h2 className="font-semibold">
        {admin ? "Administrator review" : "Previous entries"}
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setQuery(
            new URLSearchParams(
              Object.entries(filters).filter(([, v]) => v),
            ).toString(),
          );
        }}
        className="my-3 grid grid-cols-2 gap-2 sm:grid-cols-3"
      >
        {(
          [
            ["start", "From"],
            ["end", "To"],
            ["subject", "Subject"],
            ["class_name", "Class"],
            ["division", "Division"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="min-w-0 text-sm">
            {label}
            <input
              className={field + " min-w-0"}
              type={["start", "end"].includes(k) ? "date" : "text"}
              value={filters[k]}
              onChange={(e) => setFilters({ ...filters, [k]: e.target.value })}
            />
          </label>
        ))}
        <Button type="submit" variant="secondary" className="self-end">
          Filter entries
        </Button>
      </form>
      {!result ? (
        <Feedback error={error} reload={reload} />
      ) : !result.length ? (
        <p className="text-text-muted">No matching logbook entries.</p>
      ) : (
        result.slice(0, 50).map((entry) => (
          <div className="border-t border-border" key={entry.id}>
            <LogDetails entry={entry} />
            {!admin && ["DRAFT", "RETURNED"].includes(entry.status) && (
              <button className={link} onClick={() => setEdit(entry)}>
                Edit entry
              </button>
            )}
            {admin && entry.status === "SUBMITTED" && (
              <button
                className={link}
                onClick={() => {
                  setReview(entry);
                  setNote("");
                  setIssue("");
                }}
              >
                Review entry
              </button>
            )}
          </div>
        ))
      )}
      {result && (page > 0 || result.length > 50) && (
        <nav aria-label="Logbook pages" className="flex items-center gap-3">
          <Button
            variant="secondary"
            disabled={!page}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous page
          </Button>
          <span>Page {page + 1}</span>
          <Button
            variant="secondary"
            disabled={result.length <= 50}
            onClick={() => setPage((p) => p + 1)}
          >
            Next page
          </Button>
        </nav>
      )}
      {edit && (
        <EntryEditor
          item={edit}
          old={edit}
          onSave={reload}
          onClose={() => setEdit(null)}
        />
      )}
      {review && (
        <Modal
          isOpen
          onClose={() => setReview(null)}
          title="Review logbook submission"
        >
          <LogDetails entry={review} />
          <label className="text-sm">
            Feedback
            <textarea
              className={field}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {issue && <p role="alert">{issue}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => decide("APPROVED")}>
              Approve
            </Button>
            <Button
              variant="secondary"
              disabled={busy || !note.trim()}
              onClick={() => decide("RETURNED")}
            >
              Return to teacher
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}

export function TeacherLogbook({ admin = false }: { admin?: boolean }) {
  return admin ? (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Teaching logbook</h1>
      <LogBrowser admin />
    </div>
  ) : (
    <FacultyLogbook />
  );
}

function FacultyLogbook() {
  const [day, setDay] = useState("");
  const { result, error, reload } = useResource<Schedule>(
    "/teaching/schedule?days=1" + (day ? "&start=" + day : ""),
  );
  const [edit, setEdit] = useState<Lecture | null>(null),
    [version, setVersion] = useState(0);
  const missing =
    result?.lectures.filter(
      (l) =>
        l.log_status === "MISSING" &&
        !["UPCOMING", "CANCELLED", "HOLIDAY"].includes(l.status),
    ) ?? [];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Teaching logbook</h1>
      <section className={panel}>
        <h2 className="font-semibold">Missing entries</h2>
        <label className="mt-3 block max-w-xs text-sm">
          Lecture date
          <input
            type="date"
            className={field}
            value={day || result?.today || ""}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        {!result ? (
          <Feedback error={error} reload={reload} />
        ) : missing.length ? (
          missing.map((l) => (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border"
              key={l.slot_id}
            >
              <span>
                {l.subject} · {l.class_name} / {l.division} · Period {l.period}
              </span>
              <button className={link} onClick={() => setEdit(l)}>
                Add entry
              </button>
            </div>
          ))
        ) : (
          <p className="mt-3 text-text-muted">
            No missing entries for this date.
          </p>
        )}
      </section>
      <LogBrowser key={version} />
      {edit && (
        <EntryEditor
          item={edit}
          onClose={() => setEdit(null)}
          onSave={() => {
            reload();
            setVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

export function TeachingAdministration() {
  const { result, error, reload } = useResource<{
    slots: Slot[];
    teachers: Teacher[];
    conflicts: string[];
  }>("/teaching/management");
  const [slotId, setSlot] = useState(""),
    [teacher, setTeacher] = useState(""),
    [kind, setKind] = useState("OWNER"),
    [date, setDate] = useState(""),
    [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false),
    [issue, setIssue] = useState(""),
    [notice, setNotice] = useState("");
  const slot = result?.slots.find((s) => s.id === slotId);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !slot) return;
    setBusy(true);
    setIssue("");
    setNotice("");
    try {
      if (kind === "OWNER")
        await apiClient.put("/teaching/owner/" + slotId, {
          teacher_id: teacher,
        });
      else
        await apiClient.put("/teaching/exception/" + slotId + "/" + date, {
          kind,
          teacher_id: kind === "SUBSTITUTE" ? teacher : null,
          reason,
        });
      setNotice("Timetable updated.");
      reload();
    } catch (cause) {
      setIssue(formatApiErrorMessage(cause, "Unable to update this lecture."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Teaching administration</h1>
      <section className={panel}>
        <h2 className="font-semibold">
          Teaching assignments &amp; schedule changes
        </h2>
        {!result ? (
          <Feedback error={error} reload={reload} />
        ) : (
          <>
            <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-2">
              <label>
                Timetable slot
                <select
                  required
                  className={field}
                  value={slotId}
                  onChange={(e) => {
                    setSlot(e.target.value);
                    setTeacher(
                      result.slots.find((s) => s.id === e.target.value)
                        ?.teacher_id ?? "",
                    );
                  }}
                >
                  <option value="">Choose a lecture</option>
                  {result.slots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Change
                <select
                  className={field}
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                >
                  <option value="OWNER">Assign weekly teacher</option>
                  <option value="SUBSTITUTE">Arrange substitute</option>
                  <option value="CANCEL">Cancel lecture</option>
                  <option value="RESTORE">Restore original lecture</option>
                </select>
              </label>
              {["OWNER", "SUBSTITUTE"].includes(kind) && (
                <label>
                  Assigned teacher
                  <select
                    className={field}
                    required
                    value={teacher}
                    onChange={(e) => setTeacher(e.target.value)}
                  >
                    <option value="">Choose eligible teacher</option>
                    {result.teachers
                      .filter((t) => t.class_id === slot?.class_id)
                      .map((t) => (
                        <option value={t.id} key={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {kind !== "OWNER" && (
                <label>
                  Lecture date
                  <input
                    type="date"
                    className={field}
                    value={date}
                    required
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
              )}
              {["CANCEL", "SUBSTITUTE"].includes(kind) && (
                <label>
                  Reason
                  <input
                    required
                    maxLength={300}
                    className={field}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              )}
              <Button
                type="submit"
                className="self-end"
                disabled={busy || !slot}
              >
                Save timetable change
              </Button>
            </form>
            {!!result.conflicts.length && (
              <div className="mt-4">
                <h3 className="font-semibold">Scheduling conflicts</h3>
                <ul>
                  {result.conflicts.map((c, i) => (
                    <li key={i} className="text-sm">
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {issue && (
          <p className="mt-3 text-danger" role="alert">
            {issue}
          </p>
        )}
        {notice && (
          <p className="mt-3" role="status">
            {notice}
          </p>
        )}
      </section>
      <LogBrowser admin />
    </div>
  );
}
