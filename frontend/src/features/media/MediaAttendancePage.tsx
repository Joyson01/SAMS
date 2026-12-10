import { PhotoAttendancePanel } from '../../components/PhotoAttendancePanel';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Image as ImageIcon,
  Film,
  Upload,
  Play,
  RefreshCw,
  CheckCircle2,
  Trash2,
  X,
  StopCircle,
  AlertCircle,
  AlertTriangle,
  Check,
  ArrowRight,
  Users,
} from 'lucide-react';
import { fetchSessions } from '../../services/attendanceApi';
import { AttendanceSession } from '../../types/attendance';
import { VerificationBadge, VerificationWarningDialog } from './MediaVerification';
import {
  processVideoAttendance,
  overrideMediaJob,
  fetchMediaJobs,
  fetchMediaJob,
  cancelMediaJob,
  deleteMediaJob,
  validateSessionBiometrics,
} from '../../services/mediaAttendanceApi';
import {
  MediaJobResponse,
  SessionBiometricValidationResponse,
} from '../../types/mediaAttendance';
import { formatApiErrorMessage } from '../../utils/apiError';

interface MediaAttendancePageProps {
  onNavigate?: (tab: string, extra?: string) => void;
}


const MAX_VIDEO_SIZE_MB = 500;


const ALLOWED_VIDEO_EXTS = ['.mp4', '.avi', '.mkv', '.mov', '.webm'];

export const MediaAttendancePage: React.FC<MediaAttendancePageProps> = ({ onNavigate }) => {
  const [activeTab, setActiveTab] = useState<'IMAGE' | 'VIDEO'>('IMAGE');
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [sessionBiometrics, setSessionBiometrics] = useState<SessionBiometricValidationResponse | null>(null);
  const [loadingSessions, setLoadingSessions] = useState<boolean>(true);

  // Notifications
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Video Mode State
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoMetadata, setVideoMetadata] = useState<{
    duration: string;
    resolution: string;
    size: string;
  } | null>(null);
  const [sampleFps, setSampleFps] = useState<number>(3.0);
  const [activeVideoJob, setActiveVideoJob] = useState<MediaJobResponse | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState<boolean>(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const [videoWarningOpen, setVideoWarningOpen] = useState(false);
  const [videoWarningBusy, setVideoWarningBusy] = useState(false);
  const [videoWarningError, setVideoWarningError] = useState('');
  const sessionSelect = useRef<HTMLSelectElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  // History & Jobs State
  const [jobs, setJobs] = useState<MediaJobResponse[]>([]);
  const [selectedJobDetails, setSelectedJobDetails] = useState<MediaJobResponse | null>(null);

  // Refs for cleanup and overlay canvas
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeVideoBlobUrlRef = useRef<string | null>(null);

  // Clean up object URLs upon unmount to prevent browser memory leaks
  useEffect(() => {
    return () => {
      if (activeVideoBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(activeVideoBlobUrlRef.current);
        } catch (_) {}
      }
      if (pollIntervalRef.current) {
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      }
    };
  }, []);

  // Load Sessions & History
  const loadData = useCallback(async () => {
    setLoadingSessions(true);
    setErrorMessage(null);
    try {
      const [sessionList, jobList] = await Promise.all([
        fetchSessions(),
        fetchMediaJobs(),
      ]);
      const validSessions = Array.isArray(sessionList) ? sessionList : [];
      setSessions(validSessions);
      setJobs(Array.isArray(jobList) ? jobList : []);

      const active = validSessions.find((s) => s.status === 'ACTIVE');
      if (active) {
        setSelectedSessionId(active.id);
      } else if (validSessions.length > 0) {
        setSelectedSessionId(validSessions[0].id);
      }
    } catch (err: unknown) {
      console.error('Failed to load media attendance resources:', err);
      setErrorMessage('Failed to connect to backend server. Please verify services are running.');
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Load Session Biometric Enrollment Stats
  const loadSessionValidation = useCallback(async (sessionId: string) => {
    if (!sessionId) {
      setSessionBiometrics(null);
      return;
    }
    try {
      const res = await validateSessionBiometrics(sessionId);
      setSessionBiometrics(res);
    } catch (err) {
      console.warn('Could not load session biometric validation:', err);
    }
  }, []);

  useEffect(() => {
    if (selectedSessionId) {
      loadSessionValidation(selectedSessionId);
    }
  }, [selectedSessionId, loadSessionValidation]);

  // Video Progress Polling
  useEffect(() => {
    if (activeVideoJob && (activeVideoJob.status === 'PROCESSING' || activeVideoJob.status === 'QUEUED')) {
      pollIntervalRef.current = setInterval(async () => {
        try {
          const updated = await fetchMediaJob(activeVideoJob.id);
          if (updated) {
            setActiveVideoJob(updated);
            if (updated.status === 'COMPLETED' || updated.status === 'FAILED' || updated.status === 'CANCELLED') {
              if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
              const refreshedJobs = await fetchMediaJobs();
              setJobs(Array.isArray(refreshedJobs) ? refreshedJobs : []);
              if (updated.status === 'COMPLETED') {
                setSuccessMessage(`Video processing completed! ${updated.attendance_marked_count} attendance records marked.`);
              } else if (updated.status === 'FAILED') {
                setErrorMessage(`Video processing failed: ${updated.error_message || 'Engine error'}`);
              }
            }
          }
        } catch (err) {
          console.error('Error polling video job:', err);
        }
      }, 1500);
    }
    return () => {
      if (pollIntervalRef.current) if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [activeVideoJob]);

  // Handle Video Selection with Complete Validation & Safe Object URL
  const handleVideoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    // 1. File size check
    const sizeMb = file.size / (1024 * 1024);
    if (sizeMb > MAX_VIDEO_SIZE_MB) {
      setErrorMessage(`Video file is too large (${sizeMb.toFixed(1)} MB). Maximum allowed size is ${MAX_VIDEO_SIZE_MB} MB.`);
      return;
    }

    // 2. File type check
    const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_VIDEO_EXTS.includes(ext)) {
      setErrorMessage(`Unsupported video format (${ext}). Allowed formats: ${ALLOWED_VIDEO_EXTS.join(', ')}.`);
      return;
    }

    // 3. Clean up previous video object URL
    if (activeVideoBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(activeVideoBlobUrlRef.current);
      } catch (_) {}
    }

    // 4. Create safe video URL
    try {
      const url = URL.createObjectURL(file);
      activeVideoBlobUrlRef.current = url;
      setVideoFile(file);
      setActiveVideoJob(null);
      setVideoPreviewUrl(url);

      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () => {
        const dur = Math.round(vid.duration || 0);
        const mins = Math.floor(dur / 60);
        const secs = dur % 60;
        setVideoMetadata({
          duration: `${mins}m ${secs}s`,
          resolution: `${vid.videoWidth || 0} × ${vid.videoHeight || 0} px`,
          size: `${sizeMb.toFixed(2)} MB`,
        });
      };
      vid.onerror = () => {
        setErrorMessage('Failed to read video metadata.');
      };
      vid.src = url;
    } catch (urlErr) {
      console.error('Error creating video preview URL:', urlErr);
      setErrorMessage('Could not load video preview. Please try another file.');
    }
  };

  // Submit Video Processing
  const handleAnalyzeVideo = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!selectedSessionId) {
      setErrorMessage('Please select an attendance session first.');
      return;
    }
    if (!videoFile) {
      setErrorMessage('Please choose a video file to process.');
      return;
    }

    setUploadingVideo(true);
    setUploadPct(0);
    const controller = new AbortController();
    uploadAbort.current = controller;
    try {
      const job = await processVideoAttendance(selectedSessionId, videoFile, sampleFps, {
        onProgress: setUploadPct, signal: controller.signal,
      });
      setActiveVideoJob(job);
      if (job.status === 'AWAITING_VERIFICATION') { setVideoWarningError(''); setVideoWarningOpen(true); }
      const refreshedJobs = await fetchMediaJobs();
      setJobs(Array.isArray(refreshedJobs) ? refreshedJobs : []);
    } catch (err: unknown) {
      if (controller.signal.aborted) {
        setErrorMessage('Upload cancelled. Nothing was saved.');
      } else {
        setErrorMessage(formatApiErrorMessage(err, 'Failed to submit video for processing.'));
      }
    } finally {
      uploadAbort.current = null;
      setUploadingVideo(false);
      setUploadPct(null);
    }
  };

  // Decisions for a video whose capture time does not match the session (AWAITING_VERIFICATION).
  const discardAwaitingVideo = async (then?: () => void) => {
    const job = activeVideoJob;
    if (!job) return;
    setVideoWarningBusy(true);
    try {
      await deleteMediaJob(job.id);
      setActiveVideoJob(null);
      setJobs(prev => prev.filter(item => item.id !== job.id));
      setVideoWarningOpen(false);
      then?.();
    } catch (err) {
      setVideoWarningError(formatApiErrorMessage(err, 'Could not discard the upload.'));
    } finally {
      setVideoWarningBusy(false);
    }
  };

  const overrideAwaitingVideo = async (reason: string) => {
    if (!activeVideoJob) return;
    setVideoWarningBusy(true);
    setVideoWarningError('');
    try {
      const job = await overrideMediaJob(activeVideoJob.id, reason, sampleFps);
      setActiveVideoJob(job);
      setVideoWarningOpen(false);
      setSuccessMessage('Override recorded. The video is being processed.');
      const refreshedJobs = await fetchMediaJobs();
      setJobs(Array.isArray(refreshedJobs) ? refreshedJobs : []);
    } catch (err) {
      setVideoWarningError(formatApiErrorMessage(err, 'Could not record the override.'));
    } finally {
      setVideoWarningBusy(false);
    }
  };

  const clearVideoSelection = () => {
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setVideoFile(null);
    setVideoPreviewUrl(null);
  };

  // Cancel Video Job
  const handleCancelJob = async (jobId: string) => {
    try {
      await cancelMediaJob(jobId);
      if (activeVideoJob?.id === jobId) {
        setActiveVideoJob((prev) => (prev ? { ...prev, status: 'CANCELLED' } : null));
      }
      const refreshedJobs = await fetchMediaJobs();
      setJobs(Array.isArray(refreshedJobs) ? refreshedJobs : []);
      setSuccessMessage('Video processing job cancelled.');
    } catch (err) {
      setErrorMessage(formatApiErrorMessage(err, 'Could not cancel job.'));
    }
  };

  // Delete Job
  const handleDeleteJob = async (jobId: string) => {
    try {
      await deleteMediaJob(jobId);
      if (activeVideoJob?.id === jobId) setActiveVideoJob(null);
      if (selectedJobDetails?.id === jobId) setSelectedJobDetails(null);
      setJobs((prev) => prev.filter((j) => j.id !== jobId));
      setSuccessMessage('Media record deleted.');
    } catch (err) {
      setErrorMessage(formatApiErrorMessage(err, 'Failed to delete media job.'));
    }
  };

  const selectedSession = sessions.find((s) => s.id === selectedSessionId);
  const isSessionCompleted = selectedSession?.status === 'COMPLETED';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-text tracking-tight">Media Attendance</h1>
          <p className="text-sm text-text-muted mt-0.5">
            Process previously captured classroom group photos or pre-recorded lecture videos through the AI biometric engine.
          </p>
        </div>

        {onNavigate && (
          <button
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-muted hover:bg-surface-strong text-text text-xs font-bold transition self-start sm:self-auto"
          >
            <span>View Attendance Sessions</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* In-App Notifications Banner */}
      {errorMessage && (
        <div className="p-4 rounded-2xl bg-danger-soft border border-danger-border text-danger text-xs flex items-start justify-between gap-3 animate-in fade-in-50">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Error Processing Media</div>
              <div className="text-caption text-danger mt-0.5">{errorMessage}</div>
            </div>
          </div>
          <button onClick={() => setErrorMessage(null)} className="text-danger hover:text-danger p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div className="p-4 rounded-2xl bg-success-soft border border-success-border text-success text-xs flex items-start justify-between gap-3 animate-in fade-in-50">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Success</div>
              <div className="text-caption text-success mt-0.5">{successMessage}</div>
            </div>
          </div>
          <button onClick={() => setSuccessMessage(null)} className="text-success hover:text-success p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Target Session Selection & Biometrics Readiness Card */}
      <div className="bg-surface border border-border rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-primary"></span>
              <span className="text-xs font-bold text-text uppercase tracking-wider">Step 1: Select Attendance Session</span>
            </div>
            <p className="text-xs text-text-muted">
              Verified attendance records will be marked against the selected academic session.
            </p>
          </div>

          <div className="flex min-w-0 items-center gap-3 lg:w-1/2">
            {loadingSessions ? (
              <div className="flex items-center gap-2 text-xs text-text-muted">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Loading sessions...</span>
              </div>
            ) : (
              <select
                ref={sessionSelect}
                aria-label="Attendance session" disabled={!sessions.length}
                value={selectedSessionId}
                onChange={(e) => {
                  setSelectedSessionId(e.target.value);
                  setErrorMessage(null);
                }}
                className="min-h-11 w-full min-w-0 bg-surface-muted border border-border rounded-lg px-3 py-2.5 text-xs font-bold text-text focus:bg-surface focus:outline-none focus:border-info shadow-xs"
              >
                {!sessions.length && <option value="">No sessions available</option>}
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.subject} · {s.class_name} ({s.scheduled_date}) — [{s.status}]
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Biometrics Readiness Info */}
        {sessionBiometrics && (
          <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5 text-text">
                <Users className="w-4 h-4 text-text-muted" />
                <span>Enrolled Students: <strong className="text-text">{sessionBiometrics.total_enrolled_students}</strong></span>
              </div>
              <div className="flex items-center gap-1.5 text-success">
                <CheckCircle2 className="w-4 h-4 text-success" />
                <span>With Face Data: <strong className="text-success">{sessionBiometrics.students_with_face_data}</strong></span>
              </div>
              {sessionBiometrics.students_missing_face_data > 0 && (
                <div className="flex items-center gap-1.5 text-warning">
                  <AlertTriangle className="w-4 h-4 text-warning" />
                  <span>Missing Face Data: <strong className="text-warning">{sessionBiometrics.students_missing_face_data}</strong></span>
                </div>
              )}
            </div>

            {sessionBiometrics.warning_message && (
              <span className={`px-3 py-1 rounded-xl text-caption font-bold ${
                sessionBiometrics.can_process ? 'bg-warning-soft text-warning border border-warning-border' : 'bg-danger-soft text-danger border border-danger-border'
              }`}>
                {sessionBiometrics.warning_message}
              </span>
            )}
          </div>
        )}

        {activeTab === 'VIDEO' && isSessionCompleted && (
          <div className="p-3 rounded-2xl bg-warning-soft border border-warning-border text-warning text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
            <span>
              <strong>Historical Session Notice:</strong> This session is marked as <strong>COMPLETED</strong>. Processing video will append verified attendance records to this session.
            </span>
          </div>
        )}
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex items-center gap-3 border-b border-border pb-3">
        <button
          onClick={() => {
            setActiveTab('IMAGE');
            setErrorMessage(null);
          }}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${
            activeTab === 'IMAGE'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'bg-surface text-text-muted hover:bg-surface-muted border border-border'
          }`}
        >
          <ImageIcon className="w-4 h-4" />
          <span>Image Attendance</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('VIDEO');
            setErrorMessage(null);
          }}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${
            activeTab === 'VIDEO'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'bg-surface text-text-muted hover:bg-surface-muted border border-border'
          }`}
        >
          <Film className="w-4 h-4" />
          <span>Video Attendance</span>
        </button>
      </div>

      {selectedSessionId && (
        <div hidden={activeTab !== 'IMAGE'}>
          <PhotoAttendancePanel
            key={selectedSessionId}
            sessionId={selectedSessionId}
            active={selectedSession?.status === 'ACTIVE'}
            visible={activeTab === 'IMAGE'}
            onChangeSession={() => sessionSelect.current?.focus()}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: VIDEO ATTENDANCE */}
      {/* ========================================================================= */}
      {activeTab === 'VIDEO' && (
        <div className="space-y-6">
          <div className="bg-surface border border-border rounded-3xl p-6 shadow-sm space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-text flex items-center gap-2">
                <Film className="w-4 h-4 text-primary" />
                <span>Upload Recorded Classroom Video</span>
              </h2>
              <p className="text-xs text-text-muted">
                Upload a recorded lecture (MP4, AVI, MKV, WebM, MOV). Faces are tracked across frames with multi-frame verification, and exactly ONE attendance record is recorded per student.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="space-y-2">
                <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-info-soft hover:bg-info-soft text-primary text-xs font-bold transition border border-info-border">
                  <Upload className="w-4 h-4" />
                  <span>Choose Video File</span>
                  <input ref={videoInput} type="file" accept="video/mp4,video/avi,video/quicktime,video/webm,video/x-matroska" onChange={handleVideoSelect} className="hidden" />
                </label>

                {videoFile && (
                  <div className="text-xs font-mono text-text-muted space-y-0.5">
                    <div className="font-bold text-success flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>{videoFile.name}</span>
                    </div>
                    {videoMetadata && (
                      <div className="text-text-muted">
                        {videoMetadata.resolution} · {videoMetadata.duration} · {videoMetadata.size}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-text flex items-center justify-between">
                  <span>Frame Sampling Rate</span>
                  <span className="font-mono text-primary font-bold">{sampleFps} FPS</span>
                </label>
                <input
                  type="range"
                  min="1.0"
                  max="5.0"
                  step="0.5"
                  value={sampleFps}
                  onChange={(e) => setSampleFps(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-surface-strong rounded-lg appearance-none cursor-pointer accent-info"
                />
                <p className="text-caption text-text-muted">
                  Adaptive sampling balances processing speed and multi-frame tracking accuracy.
                </p>
              </div>
            </div>

            {/* Video Preview & Trigger */}
            {videoPreviewUrl && (
              <div className="space-y-4 pt-3 border-t border-border">
                <div className="max-h-72 rounded-2xl overflow-hidden bg-scrim flex items-center justify-center border border-border">
                  <video src={videoPreviewUrl} controls className="max-h-72 w-full object-contain" />
                </div>

                {uploadingVideo && <div className="space-y-1" role="status" aria-live="polite">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div className="h-full bg-primary transition-[width]" style={{ width: `${uploadPct ?? 0}%` }} />
                  </div>
                  <p className="text-xs text-text-muted">Uploading {uploadPct ?? 0}%. Keep this page open; the video is checked for its recording time before anything is processed.</p>
                </div>}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {uploadingVideo && <button type="button" onClick={() => uploadAbort.current?.abort()}
                    className="min-h-11 rounded-xl border border-border px-4 py-2 text-xs font-bold">Cancel upload</button>}
                  <button
                    onClick={handleAnalyzeVideo}
                    disabled={uploadingVideo || !selectedSessionId || (activeVideoJob !== null && activeVideoJob.status === 'PROCESSING') || (sessionBiometrics !== null && !sessionBiometrics.can_process)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-primary hover:bg-primary text-primary-foreground text-xs font-bold shadow-sm transition disabled:opacity-50"
                  >
                    {uploadingVideo ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Uploading video… {uploadPct ?? 0}%</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4" />
                        <span>Process Video Attendance</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Active Video Processing Job Progress Card */}
          {activeVideoJob && (
            <div className="bg-surface border border-border rounded-3xl p-6 shadow-sm space-y-4 animate-in fade-in-50">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold uppercase text-text-muted tracking-wider">Video Job Status</div>
                  <div className="text-base font-bold text-text">{activeVideoJob.filename}</div>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 ${
                      activeVideoJob.status === 'COMPLETED'
                        ? 'bg-success-soft text-success border border-success-border'
                        : activeVideoJob.status === 'PROCESSING' || activeVideoJob.status === 'QUEUED'
                        ? 'bg-info-soft text-primary border border-info-border'
                        : 'bg-danger-soft text-danger border border-danger-border'
                    }`}
                  >
                    {(activeVideoJob.status === 'PROCESSING' || activeVideoJob.status === 'QUEUED') && (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    )}
                    {activeVideoJob.status === 'COMPLETED' && <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>{activeVideoJob.status}</span>
                  </span>

                  {activeVideoJob.status === 'AWAITING_VERIFICATION' && (
                    <button type="button" onClick={() => { setVideoWarningError(''); setVideoWarningOpen(true); }}
                      className="min-h-11 rounded-full border border-warning-border bg-warning-soft px-3 py-1 text-xs font-bold text-warning">
                      Review warning
                    </button>
                  )}
                  {(activeVideoJob.status === 'PROCESSING' || activeVideoJob.status === 'QUEUED') && (
                    <button
                      onClick={() => handleCancelJob(activeVideoJob.id)}
                      className="px-3 py-1 rounded-full bg-danger-soft text-danger hover:bg-danger-soft text-xs font-bold border border-danger-border flex items-center gap-1 transition"
                    >
                      <StopCircle className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}
                </div>
              </div>

              {activeVideoJob.verification && <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-text-muted">Recording time check</span>
                <VerificationBadge evidence={activeVideoJob.verification} />
                {activeVideoJob.verification.override_reason && <span className="text-text-muted">Override: {activeVideoJob.verification.override_reason}</span>}
              </div>}
              {activeVideoJob.status === 'AWAITING_VERIFICATION' && <p className="text-sm text-warning">
                Waiting for your decision. The video is stored but not processed, and no attendance is marked.
              </p>}

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-text-muted">Processing Progress</span>
                  <span className="text-primary font-mono">{(activeVideoJob.progress_pct || 0).toFixed(1)}%</span>
                </div>
                <div className="w-full h-2.5 bg-surface-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-300 rounded-full"
                    style={{ width: `${Math.min(100, activeVideoJob.progress_pct || 0)}%` }}
                  />
                </div>
              </div>

              {/* Live Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center pt-2">
                <div className="bg-surface-muted border border-border/70 rounded-2xl p-3">
                  <div className="text-caption uppercase font-bold text-text-muted">Frames Processed</div>
                  <div className="text-lg font-bold text-text mt-0.5">
                    {activeVideoJob.frames_processed || 0} / {activeVideoJob.frames_total || 0}
                  </div>
                </div>
                <div className="bg-surface-muted border border-border/70 rounded-2xl p-3">
                  <div className="text-caption uppercase font-bold text-text-muted">Faces Tracked</div>
                  <div className="text-lg font-bold text-text mt-0.5">{activeVideoJob.faces_detected_total || 0}</div>
                </div>
                <div className="bg-success-soft/70 border border-success-border/60 rounded-2xl p-3">
                  <div className="text-caption uppercase font-bold text-success">Students Verified</div>
                  <div className="text-lg font-bold text-success mt-0.5">{activeVideoJob.recognized_count || 0}</div>
                </div>
                <div className="bg-info-soft/70 border border-info-border/60 rounded-2xl p-3">
                  <div className="text-caption uppercase font-bold text-primary">Attendance Marked</div>
                  <div className="text-lg font-bold text-primary mt-0.5">{activeVideoJob.attendance_marked_count || 0}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: MEDIA PROCESSING HISTORY TABLE */}
      {/* ========================================================================= */}
      <div className="bg-surface border border-border rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h3 className="text-base font-bold text-text">Media Attendance Processing History</h3>
            <p className="text-xs text-text-muted">
              Audit log of all image and video attendance jobs executed on this system.
            </p>
          </div>
          <button
            onClick={loadData}
            className="p-2 text-text-muted hover:text-text-muted transition rounded-lg hover:bg-surface-muted"
            title="Refresh History"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {jobs.length === 0 ? (
          <div className="p-12 text-center text-text-muted text-xs space-y-2">
            <Film className="w-8 h-8 text-text-muted mx-auto" />
            <p className="font-bold text-text">No media processing history yet</p>
            <p className="text-text-muted max-w-sm mx-auto">
              Upload a classroom image or lecture video to begin attendance processing.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-border rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-muted text-text-muted border-b border-border font-bold uppercase text-caption">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Media</th>
                  <th className="p-3">Session</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Faces Detected</th>
                  <th className="p-3 text-right">Verified</th>
                  <th className="p-3 text-right">Unknown</th>
                  <th className="p-3 text-right">Marked</th>
                  <th className="p-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-text">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-surface-muted/70 transition">
                    <td className="p-3 whitespace-nowrap text-caption text-text-muted font-mono">
                      {new Date(job.created_at).toLocaleString()}
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-text flex items-center gap-1.5">
                        {job.media_type === 'IMAGE' ? (
                          <ImageIcon className="w-3.5 h-3.5 text-info shrink-0" />
                        ) : (
                          <Film className="w-3.5 h-3.5 text-primary shrink-0" />
                        )}
                        <span className="truncate max-w-[140px]">{job.filename}</span>
                      </div>
                      <div className="text-caption text-text-muted">{job.resolution || '—'}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-text">{job.session_subject || 'Session'}</div>
                      <div className="text-caption text-text-muted">{job.session_class || 'TE-B'}</div>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-caption ${
                          job.status === 'COMPLETED'
                            ? 'bg-success-soft text-success border border-success-border'
                            : job.status === 'PROCESSING' || job.status === 'QUEUED'
                            ? 'bg-info-soft text-primary border border-info-border'
                            : 'bg-danger-soft text-danger border border-danger-border'
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-text">{job.faces_detected_total || 0}</td>
                    <td className="p-3 text-right font-mono font-bold text-success">{job.recognized_count || 0}</td>
                    <td className="p-3 text-right font-mono text-text-muted">{job.unknown_count || 0}</td>
                    <td className="p-3 text-right font-mono font-bold text-primary">{job.attendance_marked_count || 0}</td>
                    <td className="p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setSelectedJobDetails(job)}
                          className="px-2.5 py-1 rounded-lg bg-info-soft hover:bg-info-soft text-primary text-caption font-bold transition border border-info-border"
                        >
                          View
                        </button>
                        <button
                          onClick={() => handleDeleteJob(job.id)}
                          className="p-1 rounded-lg text-text-muted hover:text-danger transition"
                          title="Delete Job Record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Job Results Modal */}
      {selectedJobDetails && (
        <div className="fixed inset-0 z-50 bg-scrim/60 flex items-center justify-center p-4">
          <div className="bg-surface rounded-3xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-2xl space-y-5 animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-black text-text flex items-center gap-2">
                  <span>Processing Summary</span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-surface-muted text-text">
                    {selectedJobDetails.media_type}
                  </span>
                </h3>
                <p className="text-xs text-text-muted font-mono mt-0.5">{selectedJobDetails.filename}</p>
              </div>
              <button
                onClick={() => setSelectedJobDetails(null)}
                className="p-1.5 rounded-full hover:bg-surface-muted text-text-muted hover:text-text-muted transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-2xl bg-surface-muted border border-border">
                <div className="text-caption uppercase font-bold text-text-muted">Faces Detected</div>
                <div className="text-lg font-black text-text mt-0.5">{selectedJobDetails.faces_detected_total || 0}</div>
              </div>
              <div className="p-3 rounded-2xl bg-success-soft border border-success-border">
                <div className="text-caption uppercase font-bold text-success">Verified Students</div>
                <div className="text-lg font-black text-success mt-0.5">{selectedJobDetails.recognized_count || 0}</div>
              </div>
              <div className="p-3 rounded-2xl bg-info-soft border border-info-border">
                <div className="text-caption uppercase font-bold text-primary">Attendance Marked</div>
                <div className="text-lg font-black text-primary mt-0.5">{selectedJobDetails.attendance_marked_count || 0}</div>
              </div>
              <div className="p-3 rounded-2xl bg-surface-muted border border-border">
                <div className="text-caption uppercase font-bold text-text-muted">Unknown Faces</div>
                <div className="text-lg font-black text-text mt-0.5">{selectedJobDetails.unknown_count || 0}</div>
              </div>
            </div>

            {/* Recognized Students Table in Modal */}
            {Array.isArray(selectedJobDetails.summary_json?.recognized) && selectedJobDetails.summary_json.recognized.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-text">Recognized Students</h4>
                <div className="overflow-x-auto border border-border rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-muted text-text-muted border-b border-border font-bold uppercase text-caption">
                      <tr>
                        <th className="p-2.5">Student Name</th>
                        <th className="p-2.5">Roll / Code</th>
                        <th className="p-2.5">Confidence</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5">Attendance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-text">
                      {selectedJobDetails.summary_json.recognized.map((st, idx: number) => (
                        <tr key={idx}>
                          <td className="p-2.5 font-bold text-text">{st.student_name}</td>
                          <td className="p-2.5 font-mono text-caption text-text-muted">{st.roll_number || st.student_code || '—'}</td>
                          <td className="p-2.5 font-mono font-bold text-success">{st.confidence_pct}%</td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded bg-success-soft text-success font-bold text-caption border border-success-border">
                              {st.status || 'VERIFIED'}
                            </span>
                          </td>
                          <td className="p-2.5">
                            <span className="px-2.5 py-0.5 rounded-full bg-success-soft text-success font-bold text-caption border border-success-border">
                              MARKED PRESENT
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {selectedJobDetails.error_message && (
              <div className="p-3.5 rounded-2xl bg-danger-soft border border-danger-border text-danger text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Error Details:</div>
                  <div className="font-mono text-caption text-danger mt-0.5">{selectedJobDetails.error_message}</div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <VerificationWarningDialog
        open={videoWarningOpen && activeVideoJob?.status === 'AWAITING_VERIFICATION' && !!activeVideoJob.verification}
        items={activeVideoJob?.verification ? [activeVideoJob.verification] : []}
        busy={videoWarningBusy}
        error={videoWarningError}
        onClose={() => setVideoWarningOpen(false)}
        onCancel={() => void discardAwaitingVideo(clearVideoSelection)}
        onReplace={() => void discardAwaitingVideo(() => { clearVideoSelection(); window.setTimeout(() => videoInput.current?.click(), 0); })}
        onChangeSession={() => void discardAwaitingVideo(() => sessionSelect.current?.focus())}
        onOverride={reason => void overrideAwaitingVideo(reason)}
      />
    </div>
  );
};
