import { useEffect, useRef, useState } from 'react';
import { Circle, Film, RotateCcw, ScanFace, Square, Upload, Video } from 'lucide-react';
import { Button } from '../../components/ui';
import { CheckedImage, type MatchResult } from './faceMatchShared';
import { sampleTimes, summarizeVideoMatches, type CheckedFrame } from './videoFaceSummary';

const MAX_RECORD_SECONDS = 20;
const MAX_FILE_BYTES = 300 * 1024 * 1024;
const MAX_FRAMES = 24;
const FRAME_MAX_SIDE = 1280;

type Clip = { url: string; name: string; durationHint?: number };
type Mode = 'upload' | 'record';

const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function waitFor(target: HTMLMediaElement, event: string, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error('decode')); };
    const abort = () => { cleanup(); reject(new DOMException('Aborted', 'AbortError')); };
    const cleanup = () => {
      target.removeEventListener(event, done);
      target.removeEventListener('error', fail);
      signal?.removeEventListener('abort', abort);
    };
    target.addEventListener(event, done, { once: true });
    target.addEventListener('error', fail, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Load a clip into a detached <video> and return it with a usable duration. */
async function openClip(clip: Clip, signal: AbortSignal) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = clip.url;
  await waitFor(video, 'loadeddata', signal);
  let duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    // Recordings from MediaRecorder often report Infinity until the end is reached.
    if (clip.durationHint) duration = clip.durationHint;
    else {
      video.currentTime = Number.MAX_SAFE_INTEGER;
      await waitFor(video, 'seeked', signal);
      duration = Number.isFinite(video.duration) ? video.duration : video.currentTime;
    }
  }
  return { video, duration };
}

async function grabFrame(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  if (Math.abs(video.currentTime - time) > 0.01) {
    video.currentTime = time;
    await waitFor(video, 'seeked', signal);
  }
  const scale = Math.min(1, FRAME_MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('frame');
  return blob;
}

function recorderType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
    .find(type => MediaRecorder.isTypeSupported?.(type)) ?? '';
}

export function VideoFaceCheck({ analyze }: { analyze: (frame: Blob, signal: AbortSignal) => Promise<MatchResult> }) {
  const [mode, setMode] = useState<Mode>('upload');
  const [clip, setClip] = useState<Clip>();
  const [frames, setFrames] = useState<CheckedFrame[]>([]);
  const [frameUrls, setFrameUrls] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [error, setError] = useState('');
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const job = useRef<AbortController>();
  const live = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream>();
  const recorder = useRef<MediaRecorder>();
  const frameUrlsRef = useRef<string[]>([]);

  const stopCamera = () => {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = undefined;
    if (live.current) live.current.srcObject = null;
  };

  // Release the camera, stop work and free object URLs when leaving.
  useEffect(() => () => {
    job.current?.abort();
    if (recorder.current?.state === 'recording') recorder.current.stop();
    stopCamera();
    frameUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
  }, []);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  function resetResults() {
    job.current?.abort();
    job.current = undefined;
    setProgress(undefined);
    frameUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    frameUrlsRef.current = [];
    setFrames([]);
    setFrameUrls([]);
    setError('');
  }

  function selectClip(next: Clip | undefined) {
    resetResults();
    setClip(next);
  }

  async function startRecording() {
    resetResults();
    setClip(undefined);
    const type = recorderType();
    if (type === null || !navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot record video. Upload a video instead.');
      return;
    }
    try {
      stopCamera();
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
      });
    } catch {
      setError('Camera access was blocked or no camera was found. Allow camera access and try again.');
      return;
    }
    if (live.current) { live.current.srcObject = stream.current; void live.current.play().catch(() => undefined); }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
    recorder.current = rec;
    const started = performance.now();
    const timer = window.setInterval(() => {
      const seconds = (performance.now() - started) / 1000;
      setElapsed(seconds);
      if (seconds >= MAX_RECORD_SECONDS && rec.state === 'recording') rec.stop();
    }, 200);
    rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    rec.onstop = () => {
      window.clearInterval(timer);
      stopCamera();
      setRecording(false);
      const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
      if (!blob.size) { setError('Nothing was recorded. Try again.'); return; }
      const seconds = Math.min(MAX_RECORD_SECONDS, (performance.now() - started) / 1000);
      setClip({ url: URL.createObjectURL(blob), name: 'Recording', durationHint: seconds });
    };
    setElapsed(0);
    setRecording(true);
    rec.start(250);
  }

  async function checkClip() {
    if (!clip || job.current) return;
    resetResults();
    const controller = new AbortController();
    job.current = controller;
    const collected: CheckedFrame[] = [];
    try {
      const { video, duration } = await openClip(clip, controller.signal);
      const times = sampleTimes(duration, MAX_FRAMES);
      setProgress({ done: 0, total: times.length });
      for (const time of times) {
        const frame = await grabFrame(video, time, controller.signal);
        const result = await analyze(frame, controller.signal);
        if (controller.signal.aborted) return;
        collected.push({ time, result });
        frameUrlsRef.current.push(URL.createObjectURL(frame));
        setFrames([...collected]);
        setFrameUrls([...frameUrlsRef.current]);
        setProgress({ done: collected.length, total: times.length });
      }
      video.removeAttribute('src');
      video.load();
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
      setError(err instanceof Error && err.message === 'decode'
        ? 'This video can’t be played in your browser. Try an MP4 (H.264) or WebM file.'
        : 'Could not check this video. Try a shorter clip with good lighting.');
    } finally {
      if (job.current === controller) { job.current = undefined; setProgress(undefined); }
    }
  }

  function cancel() {
    job.current?.abort();
    job.current = undefined;
    setProgress(undefined);
  }

  const checking = !!job.current && !!progress;
  const summary = frames.length ? summarizeVideoMatches(frames) : null;
  const best = summary?.bestFrame != null ? { url: frameUrls[summary.bestFrame], frame: frames[summary.bestFrame] } : null;

  return <div className="space-y-4">
    <div role="group" aria-label="Video source" className="grid w-full grid-cols-2 gap-1 rounded-xl border border-border bg-surface-muted p-1 sm:max-w-xs">
      {(['upload', 'record'] as const).map(option => <Button key={option} variant={mode === option ? 'primary' : 'ghost'}
        className="min-w-0 !px-2" aria-pressed={mode === option} disabled={recording || checking}
        icon={option === 'upload' ? <Upload size={17} aria-hidden="true" /> : <Video size={17} aria-hidden="true" />}
        onClick={() => { if (mode !== option) { selectClip(undefined); stopCamera(); setMode(option); } }}>
        {option === 'upload' ? 'Upload video' : 'Record video'}
      </Button>)}
    </div>

    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,3fr)_minmax(14rem,2fr)]">
      <div className="min-w-0 space-y-3">
        {mode === 'upload' && <label className="flex min-h-24 cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-dashed border-border bg-surface-muted p-3 focus-within:ring-2 focus-within:ring-primary sm:p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Film size={19} aria-hidden="true" /></span>
          <span><span className="block text-sm font-semibold">{clip ? 'Choose another video' : 'Choose a video'}</span>
            <span className="mt-1 block text-xs text-text-muted">MP4 or WebM · checked on this device frame by frame, not uploaded</span></span>
          <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*" disabled={checking} className="sr-only"
            onChange={event => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = '';
              if (!file) return;
              if (file.size > MAX_FILE_BYTES) { selectClip(undefined); setError('Choose a video under 300 MB.'); return; }
              selectClip({ url: URL.createObjectURL(file), name: file.name });
            }} />
        </label>}

        {mode === 'record' && !clip && <div className="space-y-3">
          <div className="relative overflow-hidden rounded-xl border border-dashed border-border bg-surface-muted">
            <video ref={live} muted playsInline aria-label="Camera preview"
              className={`block aspect-video w-full object-cover ${recording ? '' : 'hidden'} ${facing === 'user' ? '-scale-x-100' : ''}`} />
            {!recording && <div className="grid aspect-video place-items-center p-4 text-center">
              <div><Video className="mx-auto text-primary" size={22} aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold">Camera is off</p>
                <p className="mt-1 text-xs text-text-muted">Record up to {MAX_RECORD_SECONDS} seconds. The clip stays in this browser.</p></div>
            </div>}
            {recording && <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-danger-fill px-2 py-0.5 text-xs font-semibold text-on-solid" role="status">
              <Circle size={9} fill="currentColor" aria-hidden="true" /> {formatTime(elapsed)} / {formatTime(MAX_RECORD_SECONDS)}
            </span>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-40 flex-1 gap-1 text-sm">Camera
              <select className="min-h-11 rounded-lg border border-border bg-surface px-3" value={facing} disabled={recording}
                onChange={event => setFacing(event.target.value as typeof facing)}>
                <option value="user">Front camera</option>
                <option value="environment">Back camera</option>
              </select>
            </label>
            {recording
              ? <Button variant="danger" icon={<Square size={15} aria-hidden="true" />} onClick={() => recorder.current?.stop()}>Stop recording</Button>
              : <Button icon={<Circle size={15} aria-hidden="true" />} onClick={() => void startRecording()}>Start recording</Button>}
          </div>
        </div>}

        {clip && <div className="space-y-3">
          <video src={clip.url} controls playsInline className="block max-h-80 w-full rounded-xl bg-black" aria-label={`Selected video: ${clip.name}`} />
          <div className="flex flex-wrap gap-2">
            {checking
              ? <Button variant="secondary" onClick={cancel}>Cancel check</Button>
              : <Button icon={<ScanFace size={16} aria-hidden="true" />} onClick={() => void checkClip()}>{summary ? 'Check again' : 'Check this video'}</Button>}
            {mode === 'record' && !checking && <Button variant="ghost" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={() => selectClip(undefined)}>Record again</Button>}
          </div>
        </div>}

        {progress && <div role="status" className="space-y-1">
          <p className="text-sm">Checking frame {Math.min(progress.done + 1, progress.total)} of {progress.total}…</p>
          <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${100 * progress.done / progress.total}%` }} />
          </div>
        </div>}
        {best && <CheckedImage url={best.url} match={best.frame.result}
          caption={`Best frame · ${formatTime(best.frame.time)}`} alt="The video frame with the clearest match" />}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>

      <aside className="min-w-0 rounded-xl border border-border bg-surface-muted/40 p-4">
        <div className="flex items-center gap-2">
          <ScanFace size={18} className="shrink-0 text-primary" aria-hidden="true" />
          <h4 className="min-w-0 text-sm font-semibold">Video results</h4>
        </div>
        {!summary ? <p className="mt-2 text-sm text-text-muted">
          {checking ? 'Results appear as frames are checked.' : clip ? 'Select “Check this video” to scan it.' : mode === 'record' ? 'Record a short clip to check it.' : 'Choose a video to check it.'}
        </p> : <>
          <p className="mt-2 text-sm text-text-muted">
            Faces found in <strong className="font-semibold text-text">{summary.framesWithFaces} of {summary.framesChecked}</strong> frames checked
          </p>
          {frames[0]?.result.gallery_size === 0 && <p className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">Your class has no saved face profiles yet.</p>}
          {summary.people.length ? <ol className="mt-3 divide-y divide-border border-t border-border">
            {summary.people.map(person => <li key={person.name} className="min-w-0 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <p className="min-w-0 break-words font-medium">{person.name}</p>
                <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${person.matchedFrames ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'}`}>
                  {person.matchedFrames ? 'Matched' : 'Possible match'}
                </span>
              </div>
              <p className="mt-1 text-xs text-text-muted">
                {person.matchedFrames ? `Matched in ${person.matchedFrames} frame${person.matchedFrames === 1 ? '' : 's'}` : `Possible in ${person.possibleFrames} frame${person.possibleFrames === 1 ? '' : 's'}`}
                {' · '}best similarity {person.bestSimilarity.toFixed(3)} · {formatTime(person.firstSeen)}–{formatTime(person.lastSeen)}
              </p>
            </li>)}
          </ol> : summary.framesWithFaces ? <p className="mt-3 text-sm">No one from your class was matched.</p>
            : <p className="mt-3 text-sm">No faces detected. Try better lighting and face the camera.</p>}
          {(summary.unknownDetections > 0 || summary.lowQualityDetections > 0) && <p className="mt-2 text-xs text-text-muted">
            {summary.unknownDetections > 0 && `${summary.unknownDetections} unmatched face detection${summary.unknownDetections === 1 ? '' : 's'}`}
            {summary.unknownDetections > 0 && summary.lowQualityDetections > 0 && ' · '}
            {summary.lowQualityDetections > 0 && `${summary.lowQualityDetections} too blurry or small to check`}
          </p>}
          <p className="mt-3 border-t border-border pt-3 text-xs text-text-muted">Up to {MAX_FRAMES} frames are sampled evenly. The video isn’t saved and attendance isn’t changed.</p>
        </>}
      </aside>
    </div>
  </div>;
}
