import { PageSkeleton } from '../../components/ui/Skeleton';
import { useDialogFeedback } from '../../components/common/useDialogFeedback';
import { Modal } from '../../components/ui/Modal';
import React, { useState, useEffect } from 'react';
import {
  Calendar,
  AlertCircle,
  Plus,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Edit2,
  Layers,
} from 'lucide-react';
import {
  fetchClassTimetable,
  fetchClasses,
  fetchSubjects,
  updateTimetableEntry,
} from '../../services/subjectApi';
import { createSession } from '../../services/attendanceApi';
import { ClassSection, Subject, TimetableEntry } from '../../types/subject';
import { SessionCreatePayload } from '../../types/attendance';
import { formatApiErrorMessage } from '../../utils/apiError';

interface TimetablePageProps {
  canEdit?: boolean;
  onNavigate?: (tab: string, extra?: string) => void;
}

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const TimetablePage: React.FC<TimetablePageProps> = ({ onNavigate, canEdit = false }) => {
  const { notify, feedback } = useDialogFeedback();
  const [loadError, setLoadError] = useState('');
  // State
  const [classes, setClasses] = useState<ClassSection[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [catalogError, setCatalogError] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(true);
  const loadData = () => setRefresh(value => value + 1);
  const [selectedClass, setSelectedClass] = useState<ClassSection | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [timetableEntries, setTimetableEntries] = useState<TimetableEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const reload = () => setRefresh(value => value + 1);
    window.addEventListener('timetable-updated', reload);
    return () => window.removeEventListener('timetable-updated', reload);
  }, []);

  // Week selection state (stores Monday of selected week)
  const [weekStartDate, setWeekStartDate] = useState<Date>(() => {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is sunday
    return new Date(d.setDate(diff));
  });

  // Create Session Quick Modal
  const [sessionModalSlot, setSessionModalSlot] = useState<TimetableEntry | null>(null);
  const [sessionForm, setSessionForm] = useState<SessionCreatePayload>({
    class_name: '',
    subject: '',
    room: '',
    start_time: '09:00',
    end_time: '10:00',
    late_threshold_minutes: 10,
    attendance_mode: 'AI_FACE_RECOGNITION',
  });
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [creatingSession, setCreatingSession] = useState<boolean>(false);
  const [conflictSessionId, setConflictSessionId] = useState<string | null>(null);

  // Edit / Map Slot Modal
  const [editingEntry, setEditingEntry] = useState<TimetableEntry | null>(null);
  const [editSubjectId, setEditSubjectId] = useState<string>('');
  const [editRoom, setEditRoom] = useState<string>('');
  const [editBatch, setEditBatch] = useState<string>('');
  const [editLabel, setEditLabel] = useState<string>('');
  const [editType, setEditType] = useState<string>('SUBJECT');
  const [savingEdit, setSavingEdit] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    setCatalogError('');
    Promise.all([fetchClasses(undefined, undefined, 'ACTIVE'), canEdit ? fetchSubjects(undefined, undefined, 'ACTIVE') : Promise.resolve([])])
      .then(([sections, courses]) => {
        if (!active) return;
        setClasses(sections);
        setSubjects(courses);
        setSelectedClass(current => sections.find(section => section.id === current?.id) ?? sections[0] ?? null);
      }).catch(err => {
        if (active) setCatalogError(formatApiErrorMessage(err, 'Unable to load classes.'));
      }).finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [canEdit, refresh]);

  useEffect(() => {
    let active = true;
    setTimetableEntries([]);
    setLoadError('');
    if (!selectedClass) { setLoading(false); return; }
    setLoading(true);
    fetchClassTimetable(selectedClass.id)
      .then(entries => { if (active) setTimetableEntries(entries); })
      .catch(err => { if (active) setLoadError(formatApiErrorMessage(err, 'Unable to load timetable.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selectedClass, refresh]);

  // Helpers for Week Calculation
  const getWeekDates = () => {
    const dates: { [dayName: string]: { date: Date; dateStr: string; formatted: string } } = {};
    DAYS_OF_WEEK.forEach((dayName, idx) => {
      const d = new Date(weekStartDate);
      d.setDate(weekStartDate.getDate() + idx);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const formatted = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      dates[dayName] = { date: d, dateStr, formatted };
    });
    return dates;
  };

  const weekDates = getWeekDates();
  const effectiveDate = (value?: string) => {
    const legacy = value?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return legacy ? `${legacy[3]}-${legacy[2].padStart(2, '0')}-${legacy[1].padStart(2, '0')}` : value ?? '';
  };
  const scheduled = timetableEntries.filter(entry => {
    const day = DAYS_OF_WEEK.find(name => name.toLowerCase() === entry.day_of_week.toLowerCase());
    return day && entry.status === 'ACTIVE' && weekDates[day].dateStr >= effectiveDate(entry.effective_from)
      && weekDates[day].dateStr >= effectiveDate(selectedClass?.effective_from);
  });
  const days = DAYS_OF_WEEK.filter(day => scheduled.some(entry => entry.day_of_week.toLowerCase() === day.toLowerCase()));
  const [agendaDay, setAgendaDay] = useState<string>(() => DAYS_OF_WEEK[(new Date().getDay() + 6) % 7]);
  const activeDay = days.includes(agendaDay) ? agendaDay : days[0];
  const periods = Array.from(new Set(scheduled.map(entry => `${entry.start_time}/${entry.end_time}`))).sort()
    .map(pair => { const [start, end] = pair.split('/'); return { start, end }; });

  const handlePrevWeek = () => {
    const prev = new Date(weekStartDate);
    prev.setDate(weekStartDate.getDate() - 7);
    setWeekStartDate(prev);
  };

  const handleNextWeek = () => {
    const next = new Date(weekStartDate);
    next.setDate(weekStartDate.getDate() + 7);
    setWeekStartDate(next);
  };

  const handleCurrentWeek = () => {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    setWeekStartDate(new Date(d.setDate(diff)));
  };

  // Helper for current time highlight
  const isCurrentTimeSlot = (startStr: string, endStr: string, dayStr: string) => {
    const now = new Date();
    const todayName = now.toLocaleDateString('en-US', { weekday: 'long' });
    if (todayName !== dayStr) return false;

    // Compare with current week Monday
    const todayMonday = new Date();
    const day = todayMonday.getDay();
    const diff = todayMonday.getDate() - day + (day === 0 ? -6 : 1);
    todayMonday.setDate(diff);
    todayMonday.setHours(0, 0, 0, 0);

    const activeMonday = new Date(weekStartDate);
    activeMonday.setHours(0, 0, 0, 0);
    if (todayMonday.getTime() !== activeMonday.getTime()) return false;

    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    const startMins = sH * 60 + sM;
    const endMins = eH * 60 + eM;
    const currentMins = now.getHours() * 60 + now.getMinutes();
    return currentMins >= startMins && currentMins < endMins;
  };

  const isToday = (dayStr: string) => {
    const now = new Date();
    const todayName = now.toLocaleDateString('en-US', { weekday: 'long' });
    if (todayName !== dayStr) return false;

    const todayMonday = new Date();
    const day = todayMonday.getDay();
    const diff = todayMonday.getDate() - day + (day === 0 ? -6 : 1);
    todayMonday.setDate(diff);
    todayMonday.setHours(0, 0, 0, 0);

    const activeMonday = new Date(weekStartDate);
    activeMonday.setHours(0, 0, 0, 0);
    return todayMonday.getTime() === activeMonday.getTime();
  };

  // Open Create Session Modal for a specific Slot
  const handleOpenCreateSession = (entry: TimetableEntry, dayName: string) => {
    setSessionError(null);
    setConflictSessionId(null);
    setSessionModalSlot(entry);
    const slotDate = weekDates[dayName]?.dateStr || new Date().toISOString().split('T')[0];

    setSessionForm({
      class_id: selectedClass?.id,
      class_name: selectedClass?.name || '',
      timetable_entry_id: entry.id,
      subject_id: entry.subject_id || '',
      subject: entry.subject_name || entry.label,
      room: entry.room || '',
      scheduled_date: slotDate,
      start_time: entry.start_time,
      end_time: entry.end_time,
      late_threshold_minutes: 10,
      attendance_mode: 'AI_FACE_RECOGNITION',
    });
  };

  // Submit Create Session
  const handleCreateSessionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSessionError(null);
    setConflictSessionId(null);
    setCreatingSession(true);

    try {
      const payload: SessionCreatePayload = {
        ...sessionForm,
      };
      await createSession(payload);
      setSessionModalSlot(null);
      if (onNavigate) {
        onNavigate('attendance');
      } else {
        notify('Attendance session created successfully!');
      }
    } catch (err: unknown) {
      const msg = formatApiErrorMessage(err, 'Failed to create session.');
      setSessionError(msg);
      const detail = (err as { response?: { data?: { detail?: { details?: { existing_session_id?: string } } } } }).response?.data?.detail;
      if (detail && typeof detail === 'object' && detail.details?.existing_session_id) {
        setConflictSessionId(detail.details.existing_session_id);
      }
    } finally {
      setCreatingSession(false);
    }
  };

  // Open Edit Slot Modal
  const handleOpenEditSlot = (entry: TimetableEntry) => {
    setEditingEntry(entry);
    setEditSubjectId(entry.subject_id || '');
    setEditRoom(entry.room || '');
    setEditBatch(entry.batch || '');
    setEditLabel(entry.label);
    setEditType(entry.entry_type);
  };

  // Submit Edit Slot
  const handleSaveEditSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    setSavingEdit(true);
    try {
      await updateTimetableEntry(editingEntry.id, {
        subject_id: editSubjectId || undefined,
        room: editRoom || undefined,
        batch: editBatch || undefined,
        label: editLabel,
        entry_type: editType as TimetableEntry['entry_type'],
      });
      setEditingEntry(null);
      loadData();
    } catch (err) {
      notify('Failed to update timetable slot.');
    } finally {
      setSavingEdit(false);
    }
  };

  const renderEntry = (entry: TimetableEntry, dayName: string) => (
      <div key={entry.id} className="mb-2 space-y-2 rounded-xl border border-border bg-surface p-3 text-xs">
        <strong>{entry.label}</strong>
        <div className="text-text-muted">{[entry.entry_type, entry.batch, entry.room].filter(Boolean).join(' · ')}</div>
        {entry.subject_name && <div>{entry.subject_code} {entry.subject_name}</div>}
        <div className="flex flex-wrap gap-2">
          {entry.entry_type === 'SUBJECT' && <button className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary"
            onClick={() => handleOpenCreateSession(entry, dayName)}><Plus size={14} />Create Session</button>}
          {canEdit && <button className="grid min-h-11 min-w-11 place-items-center rounded-md hover:bg-surface-muted" aria-label={`Edit ${entry.label}`} onClick={() => handleOpenEditSlot(entry)}><Edit2 size={14}/></button>}
        </div>
      </div>
  );

  const renderCellContent = (day: string, start: string, end: string) => {
    const entries = scheduled.filter(entry => entry.day_of_week.toLowerCase() === day.toLowerCase()
      && entry.start_time === start && entry.end_time === end);
    return entries.length ? entries.map(entry => renderEntry(entry, day)) : <span aria-label="No slot">—</span>;
  };

  return (
    <div className="space-y-6">
      {feedback}
      {(catalogError || loadError) && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger/10 p-4 text-sm text-danger"><p>{catalogError || loadError}</p><button className="min-h-11 font-semibold underline" onClick={() => {setLoadError('');void loadData();}}>Retry</button></div>}
      {/* Timetable Header Card */}
      <div className="bg-surface rounded-xl border border-border p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-primary uppercase tracking-wider">
            <Layers className="w-4 h-4 text-primary" />
            <span>{selectedClass?.department}</span>
          </div>
          <h1 className="text-2xl font-semibold text-text">Weekly Timetable</h1>
          <label className="block text-sm font-medium">Class <select className="ml-1 min-h-11 max-w-full rounded-lg border border-border bg-surface px-2" value={selectedClass?.id ?? ''} onChange={event => {
            setTimetableEntries([]);
            setSelectedClass(classes.find(section => section.id === event.target.value) ?? null);
          }}>
            {!classes.length && <option value="">No class selected</option>}
            {classes.map(section => <option key={section.id} value={section.id}>{section.name}</option>)}
          </select></label>
          {selectedClass?.effective_from && <p>Effective from {selectedClass.effective_from}</p>}
        </div>

        {/* Week Navigator & Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-surface-muted p-1 rounded-2xl border border-border shadow-inner text-xs">
            <button
              onClick={handlePrevWeek}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg hover:bg-surface text-text-muted hover:text-text transition"
              title="Previous Week"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={handleCurrentWeek}
              className="min-h-11 px-3 py-1.5 rounded-lg font-bold bg-surface text-primary shadow-sm text-xs transition"
            >
              Today
            </button>
            <button
              onClick={handleNextWeek}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg hover:bg-surface text-text-muted hover:text-text transition"
              title="Next Week"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={loadData}
            className="min-h-11 min-w-11 p-2.5 rounded-2xl bg-surface-muted hover:bg-surface-muted text-text-muted transition"
            title="Refresh Timetable"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* College Timetable Grid */}
      <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
        {/* Week Header Indicator */}
        <div className="bg-surface-muted text-text px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-primary" />
            <span className="font-bold">
              Week of {weekStartDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
          </div>
          <div className="text-text-muted text-caption">
            {selectedClass?.name}
          </div>
        </div>

        {/* Real Table Grid */}
        {loading || catalogLoading ? <PageSkeleton label="Loading timetable" rows={3} /> : catalogError || loadError ? null : !periods.length ? <p className="p-6">{selectedClass ? 'No slots scheduled for this week.' : 'No active classes available.'}</p>  : <><div className="space-y-4 p-4 xl:hidden">
          <label className="block space-y-1 text-sm font-medium">Day
            <select className="block min-h-11 w-full rounded-lg border border-border bg-surface px-3" value={activeDay} onChange={event => setAgendaDay(event.target.value)}>
              {days.map(day => <option key={day} value={day}>{day} · {weekDates[day]?.formatted}</option>)}
            </select>
          </label>
          <ul className="space-y-3">
            {scheduled.filter(entry => entry.day_of_week.toLowerCase() === activeDay.toLowerCase())
              .sort((a, b) => a.start_time.localeCompare(b.start_time)).map(entry => <li key={entry.id}>
                <p className="mb-1 text-xs font-semibold tabular-nums text-text-muted">{entry.start_time} – {entry.end_time}{isCurrentTimeSlot(entry.start_time, entry.end_time, activeDay) && ' · Now'}</p>
                {renderEntry(entry, activeDay)}
              </li>)}
          </ul>
        </div><div className="hidden overflow-x-auto xl:block">
          <table className="w-full border-collapse text-left min-w-[900px]">
            {/* Table Header: Days of the Week */}
            <thead>
              <tr className="bg-surface-muted border-b border-border text-text text-xs font-bold">
                <th className="py-3 px-4 w-40 text-text-muted font-mono text-caption uppercase tracking-wider border-r border-border text-center">
                  TIME PERIOD
                </th>
                {days.map((day) => {
                  const isCurrentDay = isToday(day);
                  return (
                    <th
                      key={day}
                      className={`py-3 px-4 border-r border-border last:border-r-0 ${
                        isCurrentDay ? 'bg-primary/10 text-primary font-semibold' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span>{day.toUpperCase()}</span>
                        <span
                          className={`text-caption font-mono font-medium px-2 py-0.5 rounded-full ${
                            isCurrentDay ? 'bg-primary text-primary-foreground font-bold' : 'text-text-muted bg-surface-muted'
                          }`}
                        >
                          {weekDates[day]?.formatted}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            {/* Table Body: Standard Periods */}
            <tbody className="divide-y divide-border text-text text-xs">
              {periods.map((period) => {
                return (
                  <tr key={`${period.start}/${period.end}`} className="hover:bg-surface-muted/30 transition">
                    {/* Time Column */}
                    <td className="py-3 px-3 w-40 border-r border-border bg-surface-muted/60 text-center font-mono text-caption text-text-muted font-bold align-middle">
                      <div className="flex flex-col items-center justify-center space-y-0.5">
                        <span className="text-text">{period.start}</span>
                        <span className="text-text-muted text-caption font-normal">to</span>
                        <span className="text-text">{period.end}</span>
                      </div>
                    </td>

                    {/* Day Cells */}
                    {days.map((day) => {
                      const isCurrentDay = isToday(day);
                      const isNow = isCurrentTimeSlot(period.start, period.end, day);

                      return (
                        <td
                          key={day}
                          className={`p-2.5 border-r border-border last:border-r-0 align-top relative ${
                            isCurrentDay ? 'bg-primary/5' : ''
                          } ${isNow ? 'ring-2 ring-primary rounded-lg' : ''}`}
                        >
                          {isNow && (
                            <span className="absolute -top-2 right-2 px-1.5 py-0.5 rounded-md bg-primary text-primary-foreground font-semibold text-caption tracking-wider uppercase shadow-xs z-10 ">
                              ● NOW
                            </span>
                          )}
                          {renderCellContent(day, period.start, period.end)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div></>}
      </div>

      {/* ========================================================================= */}
      {/* MODAL: QUICK CREATE SESSION FROM TIMETABLE SLOT */}
      {/* ========================================================================= */}
      {sessionModalSlot && (
        <Modal isOpen title="Create attendance session" onClose={() => { if (!creatingSession) setSessionModalSlot(null); }}>
            {sessionError && (
              <div className="p-3 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">{sessionError}</span>
                  </div>
                </div>
                {conflictSessionId && onNavigate && (
                  <button
                    onClick={() => {
                      setSessionModalSlot(null);
                      onNavigate('attendance');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-danger-fill hover:bg-danger-fill text-on-solid font-bold text-caption shrink-0"
                  >
                    View Session
                  </button>
                )}
              </div>
            )}

            <form onSubmit={handleCreateSessionSubmit} className="space-y-3 text-xs">
              <div className="bg-primary-soft/60 p-3 rounded-2xl border border-primary-border space-y-1">
                <div className="font-bold text-text text-sm">{sessionModalSlot.label}</div>
                <div className="text-caption text-primary font-medium flex items-center gap-3">
                  <span>Class: {selectedClass?.name || ''}</span>
                  <span>·</span>
                  <span>
                    Time: {sessionModalSlot.start_time} – {sessionModalSlot.end_time}
                  </span>
                  {sessionModalSlot.batch && (
                    <>
                      <span>·</span>
                      <span className="font-bold">Batch {sessionModalSlot.batch}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="timetable-scheduled-date" className="font-bold text-text">Scheduled Date *</label>
                  <input id="timetable-scheduled-date"
                    type="date"
                    required
                    value={sessionForm.scheduled_date}
                    onChange={(e) => setSessionForm({ ...sessionForm, scheduled_date: e.target.value })}
                    className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="timetable-room-hall" className="font-bold text-text">Room / Hall *</label>
                  <input id="timetable-room-hall"
                    type="text"
                    required
                    value={sessionForm.room}
                    onChange={(e) => setSessionForm({ ...sessionForm, room: e.target.value })}
                    className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                  />
                </div>
              </div>


              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="timetable-attendance-mode" className="font-bold text-text">Attendance Mode</label>
                  <select id="timetable-attendance-mode"
                    value={sessionForm.attendance_mode}
                    onChange={(e) => setSessionForm({ ...sessionForm, attendance_mode: e.target.value as SessionCreatePayload['attendance_mode'] })}
                    className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                  >
                    <option value="AI_FACE_RECOGNITION">AI Face Recognition</option>
                    <option value="MANUAL">Manual Marking</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="timetable-late-threshold-min" className="font-bold text-text">Late Threshold (Min)</label>
                  <input id="timetable-late-threshold-min"
                    type="number"
                    min="0"
                    max="60"
                    value={sessionForm.late_threshold_minutes}
                    onChange={(e) =>
                      setSessionForm({
                        ...sessionForm,
                        late_threshold_minutes: parseInt(e.target.value) || 10,
                      })
                    }
                    className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setSessionModalSlot(null)}
                  className="px-4 py-2 rounded-xl bg-surface-muted hover:bg-surface-muted text-text font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingSession}
                  className="px-5 py-2 rounded-xl bg-action hover:bg-action-hover text-on-solid font-bold shadow-sm transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  {creatingSession && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Create Session</span>
                </button>
              </div>
            </form>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: EDIT / MAP TIMETABLE ENTRY */}
      {/* ========================================================================= */}
      {canEdit && editingEntry && (
        <Modal isOpen title={`Edit timetable slot · ${editingEntry.day_of_week}`} onClose={() => { if (!savingEdit) setEditingEntry(null); }}>
            <form onSubmit={handleSaveEditSlot} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label htmlFor="timetable-timetable-label" className="font-bold text-text">Timetable Label *</label>
                <input id="timetable-timetable-label"
                  type="text"
                  required
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="timetable-map-to-academic-course" className="font-bold text-text">Map to Academic Course</label>
                <select id="timetable-map-to-academic-course"
                  value={editSubjectId}
                  onChange={(e) => setEditSubjectId(e.target.value)}
                  className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                >
                  <option value="">(Unmapped Timetable Label)</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.code}] {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label htmlFor="timetable-room-lab" className="font-bold text-text">Room / Lab</label>
                  <input id="timetable-room-lab"
                    type="text"
                    value={editRoom}
                    onChange={(e) => setEditRoom(e.target.value)}
                    placeholder="e.g. CR 26, L5, SL"
                    className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="timetable-batch" className="font-bold text-text">Batch</label>
                  <input id="timetable-batch"
                    type="text"
                    value={editBatch}
                    onChange={(e) => setEditBatch(e.target.value)}
                    placeholder="e.g. B1, B2"
                    className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="timetable-entry-type" className="font-bold text-text">Entry Type</label>
                <select id="timetable-entry-type"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value)}
                  className="w-full bg-surface-muted border border-border rounded-xl px-3 py-2 text-xs font-semibold text-text focus:outline-none focus:border-primary"
                >
                  <option value="SUBJECT">SUBJECT (Teaching)</option>
                  <option value="ACTIVITY">ACTIVITY (Mentoring/Library/HM)</option>
                  <option value="BREAK">BREAK (Lunch Break)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="px-4 py-2 rounded-xl bg-surface-muted hover:bg-surface-muted text-text font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-xl bg-action hover:bg-action-hover text-on-solid font-bold flex items-center gap-1"
                >
                  {savingEdit && <RefreshCw className="w-3 h-3 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
        </Modal>
      )}
    </div>
  );
};
