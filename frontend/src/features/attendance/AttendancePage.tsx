import { localDate } from '../../utils/formatDate';
import { useDialogFeedback } from '../../components/common/useDialogFeedback';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useDebouncedValue } from '../../utils/useDebouncedValue';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Calendar,
  Users,
  Play,
  Square,
  Plus,
  RefreshCw,
  Edit3,
  Sparkles,
  MoreVertical,
  CheckCircle2,
} from 'lucide-react';
import {
  fetchSessions,
  createSession,
  startSession,
  closeSession,
  fetchSessionRoster,
  markManualAttendance,
  type ClassRosterStudentItem,
  type SessionRosterResponse,
  overrideRecord,
} from '../../services/attendanceApi';
import { fetchSubjects, fetchClasses, fetchClassTimetable } from '../../services/subjectApi';
import { formatApiErrorMessage } from '../../utils/apiError';
import { fetchCurrentTimetableEntry } from '../../services/timetableApi';
import {
  AttendanceSession,
  SessionCreatePayload,
} from '../../types/attendance';
import { Subject, ClassSection, TimetableEntry } from '../../types/subject';
import {
  Button,
  IconButton,
  StatusBadge,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Drawer,
  Modal,
  EmptyState,
  Progress,
  Feedback,
  PageSkeleton,
  useToast,
} from '../../components/ui';

const formatDisplayTime = (timeStr?: string): string => {
  if (!timeStr) return '--:--';
  const parts = timeStr.split(':');
  if (parts.length < 2) return timeStr;
  const hour = parseInt(parts[0], 10);
  const minute = parts[1].slice(0, 2);
  if (isNaN(hour)) return timeStr;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(displayHour).padStart(2, '0')}:${minute} ${ampm}`;
};

const PhotoAttendancePanel = React.lazy(() => import('../../components/PhotoAttendancePanel')
  .then(module => ({ default: module.PhotoAttendancePanel })));

export const AttendancePage: React.FC = () => {
  const { confirmAction, notify, feedback } = useDialogFeedback();
  const toast = useToast();
  // Session List State
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Filters
  const [filterClass, setFilterClass] = useState<string>('');
  const [filterSubject, setFilterSubject] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterDateRange, setFilterDateRange] = useState<string>('all'); // all, today

  // Selected Session Drawer
  const [selectedSession, setSelectedSession] = useState<AttendanceSession | null>(null);
  const selectedSessionId = selectedSession?.id ?? null;
  const [roster, setRoster] = useState<SessionRosterResponse | null>(null);
  const [rosterError, setRosterError] = useState('');
  const rosterRequest = useRef(0);
  const rosterHeading = useRef<HTMLHeadingElement>(null);
  const [sessionMode, setSessionMode] = useState<'photo' | 'manual'>('photo');
  const [loadingRecords, setLoadingRecords] = useState<boolean>(false);
  const [recordFilterStatus, setRecordFilterStatus] = useState<string>('');
  const [recordSearch, setRecordSearch] = useState<string>('');
  const recordSearchInput = useRef<HTMLInputElement>(null);

  // Dropdown reference data
  const [availableSubjects, setAvailableSubjects] = useState<Subject[]>([]);
  const [availableClasses, setAvailableClasses] = useState<ClassSection[]>([]);

  // Create Session Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [creationMode, setCreationMode] = useState<'timetable' | 'custom'>('timetable');

  // Timetable Mode State
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedTimetableDate, setSelectedTimetableDate] = useState<string>(
    localDate(new Date())
  );
  const [timetableSlots, setTimetableSlots] = useState<TimetableEntry[]>([]);
  const [timetableError, setTimetableError] = useState('');
  const [loadingTimetable, setLoadingTimetable] = useState<boolean>(false);
  const [selectedSlot, setSelectedSlot] = useState<TimetableEntry | null>(null);

  // Custom Form State
  const [createForm, setCreateForm] = useState<SessionCreatePayload>({
    class_name: '',
    subject: '',
    subject_id: '',
    class_id: '',
    timetable_entry_id: '',
    room: '',
    scheduled_date: localDate(new Date()),
    start_time: '09:00',
    end_time: '10:00',
    late_threshold_minutes: 10,
    attendance_mode: 'AI_FACE_RECOGNITION',
  });

  // Manual Override Modal
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState<boolean>(false);
  const [selectedRecord, setSelectedRecord] = useState<ClassRosterStudentItem | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<
    'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | 'MANUAL_PRESENT' | 'MANUAL_ABSENT' | 'MANUAL_EXCUSED'
  >('PRESENT');
  const [overrideRemarks, setOverrideRemarks] = useState<string>('');
  const [overrideSubmitting, setOverrideSubmitting] = useState<boolean>(false);

  const [loadError, setLoadError] = useState('');
  // Form error message
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [creatingSession, setCreatingSession] = useState<boolean>(false);

  // Row Menu Popover
  const [activeMenuSessionId, setActiveMenuSessionId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      let dateParam: string | undefined = undefined;
      if (filterDateRange === 'today') {
        dateParam = localDate(new Date());
      }

      const list = await fetchSessions({
        class_name: filterClass || undefined,
        subject_id: filterSubject || undefined,
        status: filterStatus || undefined,
        scheduled_date: dateParam,
      });
      setSessions(list);
      const url = new URL(window.location.href);
      const requested = list.find(session => session.id === url.searchParams.get('session_id'));
      if (requested) {
        setSelectedSession(requested);
        url.searchParams.delete('session_id');
        window.history.replaceState(window.history.state, '', url);
      }
    } catch (err) {
      setLoadError(formatApiErrorMessage(err, 'Unable to load this view. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [filterClass, filterSubject, filterStatus, filterDateRange]);

  useEffect(() => { void loadSessions(); }, [loadSessions]);

  useEffect(() => {
    let current = true;
    Promise.all([
      fetchSubjects(undefined, undefined, 'ACTIVE'),
      fetchClasses(undefined, undefined, 'ACTIVE'),
    ]).then(([subjects, classes]) => {
      if (!current) return;
      setAvailableSubjects(subjects);
      setAvailableClasses(classes);

      const first = classes[0];
      if (first) {
        setSelectedClassId(previous => previous || first.id);
        setCreateForm(previous => previous.class_id ? previous : {
          ...previous, class_name: first.name, class_id: first.id,
        });
      }
    }).catch(error => {
      if (current) console.error('Failed to load reference data:', error);
    });
    return () => { current = false; };
  }, []);

  // Load Timetable Slots for Create Session Modal
  useEffect(() => {
    if (!isCreateModalOpen || creationMode !== 'timetable' || !selectedClassId || !selectedTimetableDate) return;
    let current = true;
    setLoadingTimetable(true);
    setTimetableError('');
    setTimetableSlots([]);
    fetchClassTimetable(selectedClassId, undefined, selectedTimetableDate)
      .then(entries => {
        if (current) setTimetableSlots(entries.filter(entry => entry.entry_type === 'SUBJECT' || !entry.entry_type));
      })
      .catch(reason => {
        if (current) setTimetableError(formatApiErrorMessage(reason, 'Unable to load this timetable.'));
      })
      .finally(() => { if (current) setLoadingTimetable(false); });
    return () => { current = false; };
  }, [isCreateModalOpen, creationMode, selectedClassId, selectedTimetableDate]);

  const loadSessionDetails = useCallback(async (sessionId: string) => {
    const request = ++rosterRequest.current;
    setLoadingRecords(true);
    setRosterError('');
    try {
      const result = await fetchSessionRoster(sessionId);
      if (request === rosterRequest.current) setRoster(result);
    } catch (err) {
      if (request === rosterRequest.current) {
        setRosterError(formatApiErrorMessage(err, 'Unable to load the class roster.'));
      }
    } finally {
      if (request === rosterRequest.current) setLoadingRecords(false);
    }
  }, []);

  useEffect(() => {
    if (selectedSessionId) void loadSessionDetails(selectedSessionId);
    return () => { rosterRequest.current++; };
  }, [selectedSessionId, loadSessionDetails]);

  function openSession(session: AttendanceSession, mode: 'photo' | 'manual' = 'photo') {
    setSessionMode(mode);
    setRecordFilterStatus('');
    setRecordSearch('');
    setSelectedSession(session);
  }

  // Find current class Action
  const handleAutoDetectCurrentClass = async () => {
    try {
      const activeEntry = await fetchCurrentTimetableEntry();
      if (!activeEntry) {
        notify('No scheduled class found for the current time slot.');
        return;
      }

      // Check if session already exists for this slot today
      const todayStr = localDate(new Date());
      const existing = sessions.find(
        (s) =>
          s.timetable_entry_id === activeEntry.id &&
          s.scheduled_date === todayStr
      );

      if (existing) {
        openSession(existing, existing.status === 'ACTIVE' ? 'photo' : 'manual');
      } else {
        // Pre-fill creation modal
        setSelectedClassId(activeEntry.class_id);
        setSelectedTimetableDate(todayStr);
        setCreationMode('timetable');
        setSelectedSlot(activeEntry);
        setCreateForm({
          class_id: activeEntry.class_id,
          class_name: activeEntry.class_name || availableClasses.find(item => item.id === activeEntry.class_id)?.name || '',
          timetable_entry_id: activeEntry.id,
          subject_id: activeEntry.subject_id || '',
          subject: activeEntry.subject_name || activeEntry.label,
          room: activeEntry.room || '',
          scheduled_date: todayStr,
          start_time: activeEntry.start_time,
          end_time: activeEntry.end_time,
          late_threshold_minutes: 10,
          attendance_mode: 'AI_FACE_RECOGNITION',
        });
        setIsCreateModalOpen(true);
      }
    } catch (err) {
      console.error('Error auto detecting class:', err);
      notify('Unable to auto-detect class schedule.');
    }
  };

  // Start / Close Actions
  const handleStart = async (sessionId: string) => {
    try {
      const started = await startSession(sessionId);
      setSessions(current => current.map(session => session.id === sessionId ? started : session));
      openSession(started);
      if (selectedSessionId === started.id) void loadSessionDetails(started.id);
    } catch (err) {
      notify('Failed to start session.');
    }
  };

  const handleClose = async (sessionId: string) => {
    if (
      await confirmAction(
        'Are you sure you want to end and finalize this attendance session? Remaining unverified students will be marked absent.'
      )
    ) {
      try {
        const completed = await closeSession(sessionId, true);
        if (selectedSessionId === sessionId) {
          setSelectedSession(current => current?.id === sessionId ? completed : current);
          void loadSessionDetails(sessionId);
        }
        await loadSessions();
      } catch (err) {
        notify('Failed to close session.');
      }
    }
  };

  // Create Session
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setCreatingSession(true);

    try {
      const newSession = await createSession({
        ...createForm,
        timetable_entry_id: creationMode === 'timetable' ? selectedSlot?.id : undefined,
      });
      setIsCreateModalOpen(false);
      toast("Session created.");
      setSessions(current => [newSession, ...current]);
      openSession(newSession, newSession.status === 'ACTIVE' ? 'photo' : 'manual');
    } catch (err: unknown) {
      setErrorMessage(formatApiErrorMessage(err, 'Failed to create session.'));
    } finally {
      setCreatingSession(false);
    }
  };

  // Manual Override Record Submit
  const handleOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord || !selectedSessionId) return;
    if (selectedRecord.record_id && overrideRemarks.trim().length < 2) {
      notify('Enter a reason before changing an existing mark.');
      return;
    }

    setOverrideSubmitting(true);
    try {
      const remarks = overrideRemarks.trim() || 'Faculty manual adjustment';
      if (selectedRecord.record_id) {
        await overrideRecord(selectedRecord.record_id, { status: overrideStatus, remarks });
      } else {
        await markManualAttendance(selectedSessionId, selectedRecord.student_id, overrideStatus, remarks);
      }
      setIsOverrideModalOpen(false);
      toast(selectedRecord.record_id ? "Attendance updated." : "Attendance recorded.");
      await Promise.all([loadSessionDetails(selectedSessionId), loadSessions()]);
    } catch (err: unknown) {
      notify(formatApiErrorMessage(err, 'Failed to override attendance status.'));
    } finally {
      setOverrideSubmitting(false);
    }
  };

  const settledRecordSearch = useDebouncedValue(recordSearch);
  const rosterScroll = useRef<HTMLDivElement>(null);
  const sessionRoster = roster?.session_id === selectedSessionId ? roster : null;
  const filteredRecords = useMemo(() => {
    const search = settledRecordSearch.trim().toLowerCase();
    return (sessionRoster?.roster ?? []).filter(student => {
      const matchesSearch = [student.student_name, student.roll_number, student.student_code]
        .some(value => value?.toLowerCase().includes(search));
      const status = student.attendance_status.replace('MANUAL_', '');
      return matchesSearch && (!recordFilterStatus || status === recordFilterStatus);
    });
  }, [sessionRoster, settledRecordSearch, recordFilterStatus]);

  const windowRoster = filteredRecords.length > 24;
  const rosterRows = useVirtualizer({
    count: filteredRecords.length,
    getScrollElement: () => rosterScroll.current,
    getItemKey: index => filteredRecords[index].student_id,
    estimateSize: () => 56,
    overscan: 6,
    enabled: windowRoster,
  });
  const mountedRows = rosterRows.getVirtualItems();
  const rowsBefore = mountedRows[0]?.start ?? 0;
  const rowsAfter = rosterRows.getTotalSize() - (mountedRows.at(-1)?.end ?? 0);
  useEffect(() => { rosterScroll.current?.scrollTo({ top: 0 }); },
    [selectedSessionId, settledRecordSearch, recordFilterStatus]);


  const absentCount = sessionRoster?.roster.filter(student =>
    ['ABSENT', 'MANUAL_ABSENT'].includes(student.attendance_status)
  ).length ?? 0;

  const openCreate = useCallback(() => {
    setErrorMessage(null);
    setSelectedSlot(null);
    setCreationMode('timetable');
    setIsCreateModalOpen(true);
  }, []);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || isCreateModalOpen || isOverrideModalOpen) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return;

      if (event.code === 'KeyF' && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey
        && recordSearchInput.current && recordSearchInput.current.getClientRects().length) {
        event.preventDefault();
        recordSearchInput.current.focus();
      } else if (event.code === 'KeyN' && event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey && !selectedSession) {
        event.preventDefault();
        openCreate();
      }
    }

    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [isCreateModalOpen, isOverrideModalOpen, openCreate, selectedSession]);

  const filtered = Boolean(filterClass || filterSubject || filterStatus || filterDateRange !== 'all');

  return (
    <div className="space-y-5">
      {feedback}
      {loadError && <Feedback tone="danger" onAction={() => { setLoadError(''); void loadSessions(); }}>{loadError}</Feedback>}
      {/* 1. Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-text">
            Attendance
          </h1>
          <p className="text-xs sm:text-sm text-text-muted mt-0.5">
            Schedule sessions and review the class register.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={handleAutoDetectCurrentClass}
            variant="secondary"
            size="sm"
            icon={<Sparkles className="w-3.5 h-3.5 text-primary" />}
          >
            Auto Detect Current Class
          </Button>

          <Button
            onClick={openCreate}
            aria-keyshortcuts="Alt+Shift+N"
            title="Alt+Shift+N"
            variant="primary"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" />}
          >
            Create session
          </Button>
        </div>
      </div>

      {/* 2. Filters Bar */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 md:grid-cols-4">
          {/* Class Filter */}
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs font-medium text-text-muted">Class</span>
          <select
            aria-label="Filter sessions by class" value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="block w-full min-w-0 truncate rounded-md border border-control-border bg-surface px-3 py-2 text-sm text-text"
          >
            <option value="">All classes</option>
            {availableClasses.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
          </label>

          {/* Subject Filter */}
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs font-medium text-text-muted">Subject</span>
          <select
            aria-label="Filter sessions by subject" value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="block w-full min-w-0 truncate rounded-md border border-control-border bg-surface px-3 py-2 text-sm text-text"
          >
            <option value="">All subjects</option>
            {availableSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          </label>

          {/* Status Filter */}
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs font-medium text-text-muted">Status</span>
          <select
            aria-label="Filter sessions by status" value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="block w-full min-w-0 truncate rounded-md border border-control-border bg-surface px-3 py-2 text-sm text-text"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active (Live)</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          </label>

          {/* Date Filter */}
          <label className="block min-w-0 space-y-1">
            <span className="block text-xs font-medium text-text-muted">Date</span>
          <select
            aria-label="Filter sessions by date" value={filterDateRange}
            onChange={(e) => setFilterDateRange(e.target.value)}
            className="block w-full min-w-0 truncate rounded-md border border-control-border bg-surface px-3 py-2 text-sm text-text"
          >
            <option value="all">All dates</option>
            <option value="today">Today</option>
          </select>
          </label>
        </div>

        <IconButton
          label="Refresh Sessions"
          onClick={loadSessions}
          size="sm"
          variant="secondary"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-text-muted ${loading ? 'animate-spin' : ''}`} />
        </IconButton>
      </div>

      {/* 3. Compact Sessions Table */}
      {loading ? (
        <PageSkeleton label="Loading attendance sessions" />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={<Calendar size={18} aria-hidden="true" />}
          title={filtered ? 'No sessions match these filters' : 'No attendance sessions yet'}
          description={filtered ? 'Clear the filters to see all sessions.' : 'Create a session from the timetable or enter a custom time.'}
          actionLabel={filtered ? 'Clear filters' : 'Create session'}
          onAction={filtered ? () => {
            setFilterClass('');
            setFilterSubject('');
            setFilterStatus('');
            setFilterDateRange('all');
          } : openCreate}
        />
      ) : (
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Class</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead>Room</TableHead>
              <TableHead>Date & Time</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Summary</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {sessions.map((sess) => {
              const isLive = sess.status === 'ACTIVE';
              const isScheduled = sess.status === 'SCHEDULED';
              const totalCount =
                sess.total_records || (sess.present_count + sess.absent_count) || 11;

              return (
                <TableRow key={sess.id}>
                  <TableCell className="font-semibold text-text">{sess.class_name}</TableCell>
                  <TableCell className="font-semibold text-text">{sess.subject}</TableCell>
                  <TableCell className="text-text-muted">{sess.room || 'Unassigned'}</TableCell>
                  <TableCell className="text-text-muted font-mono text-xs">
                    <span>{sess.scheduled_date}</span>
                    <span className="text-text-muted"> • </span>
                    <span>{formatDisplayTime(sess.start_time)}</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={sess.status} category="session" size="sm" />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-text">
                        {isScheduled ? '—' : `${sess.present_count ?? 0} / ${totalCount}`}
                      </span>
                      {!isScheduled && totalCount > 0 && (
                        <div className="w-16 hidden sm:block">
                          <Progress
                            value={sess.present_count ?? 0}
                            max={totalCount}
                            size="sm"
                            variant="auto"
                          />
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {isLive ? (
                        <Button size="sm" onClick={() => openSession(sess)}>Take attendance</Button>
                      ) : isScheduled ? (
                        <Button
                          onClick={() => handleStart(sess.id)}
                          variant="secondary"
                          size="sm"
                          icon={<Play className="w-3 h-3 text-primary fill-current" />}
                        >
                          Start
                        </Button>
                      ) : null}

                      <Button
                        onClick={() => openSession(sess, 'manual')}
                        variant="ghost"
                        size="sm"
                      >
                        View
                      </Button>

                      <div className="relative">
                        <IconButton
                          label="Options"
                          onClick={() =>
                            setActiveMenuSessionId(
                              activeMenuSessionId === sess.id ? null : sess.id
                            )
                          }
                          size="sm"
                        >
                          <MoreVertical className="w-3.5 h-3.5 text-text-muted" />
                        </IconButton>

                        {activeMenuSessionId === sess.id && (
                          <div className="absolute right-0 mt-1 w-44 bg-surface border border-border rounded-lg shadow-lg py-1 z-30 text-xs">
                            <button
                              onClick={() => {
                                setActiveMenuSessionId(null);
                                openSession(sess, 'manual');
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-surface-muted text-text flex items-center gap-2"
                            >
                              <Users className="w-3.5 h-3.5 text-text-muted" />
                              <span>View Roster</span>
                            </button>
                            {isLive && (
                              <button
                                onClick={() => {
                                  setActiveMenuSessionId(null);
                                  handleClose(sess.id);
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-danger-soft text-danger flex items-center gap-2"
                              >
                                <Square className="w-3.5 h-3.5" />
                                <span>End Session</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {/* 4. Session Details Drawer */}
      <Drawer
        isOpen={Boolean(selectedSessionId)}
        onClose={() => setSelectedSession(null)}
        title={selectedSession ? `${selectedSession.class_name} • ${selectedSession.subject}` : 'Session Details'}
        subtitle={
          selectedSession
            ? `Room ${selectedSession.room} • ${selectedSession.scheduled_date} • ${formatDisplayTime(selectedSession.start_time)}`
            : undefined
        }
        width="lg"
        footer={
          selectedSession ? (
            <div className="flex items-center justify-between w-full">
              <div className="ml-auto flex items-center gap-2">
                {selectedSession.status === 'SCHEDULED' && (
                  <Button onClick={() => handleStart(selectedSession.id)} size="sm">Start session</Button>
                )}
                {selectedSession.status === 'ACTIVE' && (
                  <Button
                    onClick={() => handleClose(selectedSession.id)}
                    variant="danger"
                    size="sm"
                    icon={<Square className="w-3 h-3" />}
                  >
                    End Session
                  </Button>
                )}
                <Button
                  onClick={() => setSelectedSession(null)}
                  variant="secondary"
                  size="sm"
                >
                  Close
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {selectedSession && (
          <div className="space-y-5">
            {selectedSession.status === 'ACTIVE' && (
              <>
                <div className="flex flex-wrap gap-2" aria-label="Attendance method">
                  <Button aria-pressed={sessionMode === 'photo'} variant={sessionMode === 'photo' ? 'primary' : 'secondary'} onClick={() => setSessionMode('photo')}>Class photo</Button>
                  <Button aria-pressed={sessionMode === 'manual'} variant={sessionMode === 'manual' ? 'primary' : 'secondary'} onClick={() => setSessionMode('manual')}>Manual roster</Button>
                </div>
                <div hidden={sessionMode !== 'photo'}>
                  <React.Suspense fallback={<PageSkeleton label="Loading photo attendance" rows={2} />}>
                  <PhotoAttendancePanel
                    key={selectedSession.id}
                    sessionId={selectedSession.id}
                    active
                    visible={sessionMode === 'photo'}
                    onConfirmed={async () => { await Promise.all([loadSessionDetails(selectedSession.id), loadSessions()]); }}
                    onManualReview={() => {
                      setSessionMode('manual');
                      setRecordFilterStatus('NOT_RECORDED');
                      requestAnimationFrame(() => rosterHeading.current?.focus());
                    }}
                  />
                  </React.Suspense>
                </div>
              </>
            )}
            {(selectedSession.status !== 'ACTIVE' || sessionMode === 'manual') && <>
              {/* KPI Summary Strip */}
              <div className="grid grid-cols-4 gap-2 bg-surface-muted p-3 rounded-lg border border-border text-center text-xs">
                <div>
                  <div className="text-xs text-text-muted font-semibold">Total</div>
                  <div className="font-semibold text-text text-sm mt-0.5">{sessionRoster?.total_enrolled ?? 0}</div>
                </div>
                <div>
                  <div className="text-xs text-success font-semibold">Present</div>
                  <div className="font-semibold text-success text-sm mt-0.5">{sessionRoster?.present_count ?? 0}</div>
                </div>
                <div>
                  <div className="text-xs text-warning font-semibold">Late</div>
                  <div className="font-semibold text-warning text-sm mt-0.5">{sessionRoster?.late_count ?? 0}</div>
                </div>
                <div>
                  <div className="text-xs text-danger font-semibold">Absent</div>
                  <div className="font-semibold text-danger text-sm mt-0.5">{absentCount}</div>
                </div>
              </div>

              {/* Attendance Rate */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-text">Attendance Rate</span>
                  <span className="font-semibold text-text">{sessionRoster?.attendance_rate_pct ?? 0}%</span>
                </div>
                <Progress value={sessionRoster?.attendance_rate_pct ?? 0} max={100} size="sm" variant="auto" />
              </div>

              {/* Records Section */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 ref={rosterHeading} tabIndex={-1} className="text-sm font-semibold text-text">
                    Class roster ({filteredRecords.length})
                  </h4>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Filter attendance status" value={recordFilterStatus}
                      onChange={(e) => setRecordFilterStatus(e.target.value)}
                      className="px-2 py-1 bg-surface border border-border rounded text-xs text-text focus:outline-none"
                    >
                      <option value="">All Statuses</option>
                      <option value="PRESENT">Present</option>
                      <option value="LATE">Late</option>
                      <option value="ABSENT">Absent</option>
                      <option value="EXCUSED">Excused</option>
                      <option value="NOT_RECORDED">Unmarked</option>
                    </select>
                  </div>
                </div>

                <input
                  ref={recordSearchInput}
                  type="text"
                  aria-label="Search attendees" aria-keyshortcuts="Alt+Shift+F" aria-describedby="roster-search-hint" value={recordSearch}
                  onChange={(e) => setRecordSearch(e.target.value)}
                  placeholder="Search by name, roll number, or student code"
                  className="w-full bg-surface-muted border border-border rounded-lg px-3 py-1.5 text-xs text-text placeholder-text-muted focus:bg-surface focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <p id="roster-search-hint" className="hidden text-xs text-text-muted sm:block">
                  Press <kbd className="rounded border border-border bg-surface px-1">Alt+Shift+F</kbd> to search the roster.
                </p>

                {loadingRecords ? (
                  <PageSkeleton label="Loading class roster" rows={3} />
                ) : rosterError ? (
                  <div role="alert" className="space-y-2 py-4 text-sm">
                    <p>{rosterError}</p>
                    <Button size="sm" variant="secondary" onClick={() => loadSessionDetails(selectedSession.id)}>Retry roster</Button>
                  </div>
                ) : filteredRecords.length === 0 ? (
                  <div className="py-8 text-center text-text-muted text-xs border border-dashed border-border rounded-lg">
                    No students match this filter.
                  </div>
                ) : (
                  <div ref={rosterScroll} tabIndex={0} aria-label="Class roster records"
                    className="border border-border rounded-lg overflow-hidden max-h-[380px] overflow-y-auto [overflow-anchor:none]">
                    <table className="w-full table-fixed text-start text-xs" aria-rowcount={filteredRecords.length + 1}>
                      <thead className="bg-surface-muted border-b border-border text-text-muted text-xs font-semibold sticky top-0">
                        <tr>
                          <th className="w-[48%] px-2 py-2 sm:px-3">Student</th>
                          <th className="w-[27%] px-2 py-2 sm:px-3">Status</th>
                          <th className="px-2 py-2 text-end sm:px-3">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {windowRoster && rowsBefore > 0 && <tr aria-hidden="true"><td colSpan={3} style={{ height: rowsBefore }} /></tr>}
                        {(windowRoster ? mountedRows.map(row => row.index) : filteredRecords.map((_, index) => index)).map(index => {
                          const r = filteredRecords[index];
                          return <tr key={r.student_id} data-index={index} aria-rowindex={index + 2}
                            ref={windowRoster ? rosterRows.measureElement : undefined} className="hover:bg-surface-muted">
                            <td className="px-2 py-2 [overflow-wrap:anywhere] sm:px-3">
                              <div className="font-semibold text-text">{r.student_name}</div>
                              <div className="text-xs text-text-muted font-mono">
                                {r.roll_number || r.student_code}
                              </div>
                            </td>
                            <td className="px-2 py-2 sm:px-3">
                              {r.attendance_status === 'NOT_RECORDED' ? 'Unmarked' : (
                                <StatusBadge status={r.attendance_status} category="attendance" size="sm" />
                              )}
                            </td>
                            <td className="px-2 py-2 text-end sm:px-3">
                              {(r.record_id || selectedSession.status === 'ACTIVE') && (
                                <button
                                  onClick={() => {
                                    setSelectedRecord(r);
                                    const status = r.attendance_status.replace('MANUAL_', '');
                                    setOverrideStatus(status === 'LATE' || status === 'ABSENT' || status === 'EXCUSED' ? status : 'PRESENT');
                                    setOverrideRemarks('');
                                    setIsOverrideModalOpen(true);
                                  }}
                                  className="inline-flex min-h-11 items-center gap-1 rounded px-1 font-semibold text-primary sm:px-2 hover:bg-surface-muted"
                                  aria-label={`${r.record_id ? 'Edit' : 'Mark'} attendance for ${r.student_name}`}
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  {r.record_id ? 'Edit' : 'Mark'}
                                </button>
                              )}
                            </td>
                          </tr>;
                        })}
                        {windowRoster && rowsAfter > 0 && <tr aria-hidden="true"><td colSpan={3} style={{ height: rowsAfter }} /></tr>}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>}
          </div>
        )}
      </Drawer>

      {/* 5. Create Session Modal */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title="Create attendance session"
        subtitle="Schedule an attendance session from your official timetable or custom slot"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              onClick={() => setIsCreateModalOpen(false)}
              variant="secondary"
              size="sm"
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreateSubmit}
              loading={creatingSession}
              disabled={!createForm.class_id || !createForm.scheduled_date || !createForm.room.trim() || !createForm.subject.trim() || !createForm.start_time || createForm.end_time <= createForm.start_time || (creationMode === 'timetable' && (!selectedSlot || loadingTimetable || !!timetableError))}
              variant="primary"
              size="sm"
            >
              Create Session
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {errorMessage && (
            <div role="alert" className="p-2.5 rounded bg-danger-soft border border-danger-border text-danger text-xs">
              {errorMessage}
            </div>
          )}

          {/* Mode Switcher */}
          <div className="flex items-center bg-surface-muted p-1 rounded-lg">
            <button
              type="button"
              aria-pressed={creationMode === 'timetable'}
              onClick={() => {
                if (creationMode !== 'timetable') {
                  setCreationMode('timetable');
                  setSelectedSlot(null);
                }
              }}
              className={`min-h-11 flex-1 py-1.5 rounded-md font-semibold text-xs transition ${
                creationMode === 'timetable'
                  ? 'bg-surface text-primary shadow-xs'
                  : 'text-text-muted hover:text-text'
              }`}
            >
              From Timetable Slot
            </button>
            <button
              type="button"
              aria-pressed={creationMode === 'custom'}
              onClick={() => setCreationMode('custom')}
              className={`min-h-11 flex-1 py-1.5 rounded-md font-semibold text-xs transition ${
                creationMode === 'custom'
                  ? 'bg-surface text-primary shadow-xs'
                  : 'text-text-muted hover:text-text'
              }`}
            >
              Custom Session
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="session-class" className="block text-xs font-semibold text-text mb-1">Class</label>
              <select id="session-class"
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setSelectedSlot(null);
                  const cls = availableClasses.find((c) => c.id === e.target.value);
                  if (cls) {
                    setCreateForm((prev) => ({ ...prev, class_name: cls.name, class_id: cls.id }));
                  }
                }}
                className="w-full bg-surface-muted border border-border rounded-lg p-2 text-xs text-text"
              >
                {availableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="session-date" className="block text-xs font-semibold text-text mb-1">Date</label>
              <input id="session-date"
                type="date"
                value={selectedTimetableDate}
                onChange={(e) => {
                  setSelectedTimetableDate(e.target.value);
                  setSelectedSlot(null);
                  setCreateForm((prev) => ({ ...prev, scheduled_date: e.target.value }));
                }}
                className="w-full bg-surface-muted border border-border rounded-lg p-2 text-xs text-text"
              />
            </div>
          </div>
          {creationMode === 'timetable' ? (
            <div className="space-y-3">
              {/* Slot Picker */}
              <div>
                <p className="mb-1.5 font-semibold">Select timetable slot</p>
                {loadingTimetable ? (
                  <div className="py-6 text-center text-text-muted">Loading schedule...</div>
                ) : timetableError ? <p role="alert">{timetableError}</p> : timetableSlots.length === 0 ? (
                  <div className="py-6 text-center text-text-muted border border-dashed border-border rounded-lg">
                    No timetable lectures scheduled for this date.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {timetableSlots.map((slot) => {
                      const isSelected = selectedSlot?.id === slot.id;
                      return (
                        <button type="button" aria-pressed={isSelected}
                          key={slot.id}
                          onClick={() => {
                            setSelectedSlot(slot);
                            const cls = availableClasses.find((c) => c.id === selectedClassId);
                            setCreateForm({
                              class_id: selectedClassId,
                              class_name: cls?.name || '',
                              timetable_entry_id: slot.id,
                              subject_id: slot.subject_id || '',
                              subject: slot.subject_name || slot.label,
                              room: slot.room || '',
                              scheduled_date: selectedTimetableDate,
                              start_time: slot.start_time,
                              end_time: slot.end_time,
                              late_threshold_minutes: 10,
                              attendance_mode: 'AI_FACE_RECOGNITION',
                            });
                          }}
                          className={`w-full min-h-11 text-left p-2.5 rounded-lg border text-xs cursor-pointer transition flex items-center justify-between ${
                            isSelected
                              ? 'bg-primary-soft border-primary text-primary font-semibold'
                              : 'bg-surface border-border text-text hover:bg-surface-muted'
                          }`}
                        >
                          <div>
                            <div className="font-semibold">{slot.subject_name || slot.label}</div>
                            <div className="text-xs text-text-muted">
                              Room {slot.room} • {slot.start_time} – {slot.end_time}
                            </div>
                          </div>
                          {isSelected && <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="custom-subject" className="block text-xs font-semibold text-text mb-1">Subject</label>
                <select id="custom-subject"
                  value={createForm.subject_id || ''}
                  onChange={(e) => {
                    const s = availableSubjects.find((sub) => sub.id === e.target.value);
                    setCreateForm((prev) => ({
                      ...prev,
                      subject_id: e.target.value,
                      subject: s?.name || '',
                    }));
                  }}
                  className="w-full bg-surface-muted border border-border rounded-lg p-2 text-xs text-text"
                >
                  <option value="">Select Subject</option>
                  {availableSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label>Start time<input type="time" className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface-muted px-2" value={createForm.start_time} onChange={e => setCreateForm({...createForm, start_time: e.target.value})} /></label>
                <label>End time<input type="time" className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface-muted px-2" value={createForm.end_time} onChange={e => setCreateForm({...createForm, end_time: e.target.value})} /></label>
              </div>
              {createForm.end_time && createForm.end_time <= createForm.start_time && <p role="alert" className="text-danger">Choose an end time after the start time.</p>}
            </div>
          )}
          <label className="block font-semibold">Room (required)
            <input type="text" required maxLength={32} value={createForm.room} onChange={e => setCreateForm({...createForm, room: e.target.value})} className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface-muted px-2" />
          </label>
        </div>
      </Modal>

      {/* 6. Manual Override Modal */}
      <Modal
        isOpen={isOverrideModalOpen}
        onClose={() => setIsOverrideModalOpen(false)}
        title={selectedRecord?.record_id ? 'Edit attendance' : 'Record attendance'}
        subtitle={selectedRecord ? `${selectedRecord.student_name} (${selectedRecord.roll_number || selectedRecord.student_code})` : ''}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              onClick={() => setIsOverrideModalOpen(false)}
              variant="secondary"
              size="sm"
            >
              Cancel
            </Button>
            <Button
              onClick={handleOverrideSubmit}
              loading={overrideSubmitting}
              variant="primary"
              size="sm"
            >
              Save attendance
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <p className="mb-2 font-medium text-text">Attendance status</p>
            <div role="group" aria-label="Attendance status" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([
                ['PRESENT', 'Present', 'bg-success-soft border-success text-success'],
                ['LATE', 'Late', 'bg-warning-soft border-warning text-warning'],
                ['ABSENT', 'Absent', 'bg-danger-soft border-danger text-danger'],
                ['EXCUSED', 'Excused', 'bg-info-soft border-info text-info'],
              ] as const).map(([status, label, tone]) => (
                <button
                  key={status} aria-pressed={overrideStatus === status}
                  type="button"
                  onClick={() => setOverrideStatus(status)}
                  className={`min-h-11 rounded-lg border px-2 py-2 text-xs font-semibold ${overrideStatus === status ? tone : 'border-border bg-surface text-text-muted hover:bg-surface-muted'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="attendance-override-remarks" className="mb-1 block text-xs font-semibold text-text">
              {selectedRecord?.record_id ? 'Reason for changing the mark (required)' : 'Remarks (optional)'}
            </label>
            <input
              type="text"
              id="attendance-override-remarks" aria-label="Override remarks" value={overrideRemarks}
              required={Boolean(selectedRecord?.record_id)}
              minLength={selectedRecord?.record_id ? 2 : undefined}
              onChange={(e) => setOverrideRemarks(e.target.value)}
              placeholder="e.g. Verified in classroom roll call"
              className="w-full bg-surface-muted border border-border rounded-lg p-2 text-xs text-text focus:bg-surface focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
