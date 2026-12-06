import { designColor } from '../../utils/designColor';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, ChevronDown } from 'lucide-react';
import { formatApiErrorMessage } from '../../utils/apiError';

export type FaceBox = { bbox: number[]; label: string; color: string };
export type FrameResult = { boxes?: FaceBox[]; message?: string; valid?: boolean; quality?: { blur?: number; brightness?: number } };
export function WebcamPanel({ onFrame, onSample, onCapture, disabled=false, compact=false, captureLabel="Capture photo", captureBusy=false, onCameraChange, cameraOptions, secondaryAction, frameInterval=250, showGuide=true, previewControls=false, preferRear=false }: {onFrame?:(blob:Blob, signal:AbortSignal)=>Promise<FrameResult>;onSample?:(blob:Blob)=>void;onCapture?:(blob:Blob)=>void;disabled?:boolean;compact?:boolean;captureLabel?:string;captureBusy?:boolean;onCameraChange?:()=>void;cameraOptions?:ReactNode;secondaryAction?:ReactNode;frameInterval?:number;showGuide?:boolean;previewControls?:boolean;preferRear?:boolean}) {
 const video=useRef<HTMLVideoElement>(null), overlay=useRef<HTMLCanvasElement>(null), callback=useRef(onFrame), sample=useRef(onSample);
 const [captureReady, setCaptureReady] = useState(false);
 const [mirrored, setMirrored] = useState(!preferRear);
 const analyzesFrames = Boolean(onFrame || onSample);
 const containedPreview = previewControls || (compact && Boolean(cameraOptions));
 const limitFrame = preferRear || containedPreview;
 const capture = () => {
  const frame = video.current;
  if (!frame || !frame.videoWidth || !frame.videoHeight) return;
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(960, frame.videoWidth);
  canvas.height = Math.round(frame.videoHeight * canvas.width / frame.videoWidth);
  canvas.getContext('2d')?.drawImage(frame, 0, 0, canvas.width, canvas.height);
  canvas.toBlob(blob => { if (blob) onCapture?.(blob); }, 'image/jpeg', 0.85);
 };
 callback.current=onFrame; sample.current=onSample;
 const [devices,setDevices]=useState<MediaDeviceInfo[]>([]),[device,setDevice]=useState(preferRear ? 'rear' : 'front'),[running,setRunning]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[fps,setFps]=useState(0),[quality,setQuality]=useState<FrameResult['quality']>(),[valid,setValid]=useState(false);
 useEffect(()=>{
  const stopWhenHidden=()=>{if(document.hidden)setRunning(false);};
  document.addEventListener('visibilitychange',stopWhenHidden);
  return ()=>document.removeEventListener('visibilitychange',stopWhenHidden);
 },[]);
 useEffect(()=>{
  setCaptureReady(false);
  if(!running||disabled)return;
  let stopped=false,stream:MediaStream|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const controller=new AbortController();
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('2d');
  let mirror = device !== 'rear';
  let previous=performance.now();
  const tick=async()=>{
   if(stopped)return;
   const started = performance.now();
   const v=video.current;
   if(!document.hidden&&v&&v.readyState>=2&&v.videoWidth&&v.videoHeight&&context){
    const scale = Math.min(1, 960 / (limitFrame ? Math.max(v.videoWidth, v.videoHeight) : v.videoWidth));
    const width = Math.round(v.videoWidth * scale);
    const height = Math.round(v.videoHeight * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.drawImage(v,0,0,width,height);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',preferRear ? 0.68 : 0.7));
    if(blob&&!stopped){
     try{
      sample.current?.(blob);
      const result=await callback.current?.(blob,controller.signal) ?? {};
      if(stopped)return;
      setMessage(result.message||'');setQuality(result.quality);setValid(result.valid===true);setError('');
      const now=performance.now();setFps(1000/(now-previous));previous=now;
      const o=overlay.current;
      if(o){if(o.width!==width||o.height!==height){o.width=width;o.height=height;}const ctx=o.getContext('2d')!;ctx.clearRect(0,0,o.width,o.height);ctx.font='16px sans-serif';ctx.lineWidth=3;
       for(const box of result.boxes||[]){const [x1,y1,x2,y2]=box.bbox;const x=mirror ? o.width-x2 : x1;ctx.strokeStyle=box.color;ctx.fillStyle=box.color;ctx.strokeRect(x,y1,x2-x1,y2-y1);let label=box.label;while(label.length>1&&ctx.measureText(label).width>o.width-16)label=label.slice(0,-2)+'…';const textWidth=ctx.measureText(label).width;const labelX=Math.max(0,Math.min(x,o.width-textWidth-10));const labelY=Math.max(0,Math.min(y1-24,o.height-24));ctx.fillRect(labelX,labelY,textWidth+10,24);ctx.fillStyle=designColor('camera-canvas');ctx.fillText(label,labelX+5,labelY+18);}
      }
     }catch(e){if(!stopped&&!controller.signal.aborted)setError(formatApiErrorMessage(e,'Frame analysis failed.'));}
    }
   }
   // Keep one request in flight and count its time toward the sampling interval.
   if(!stopped)timer=setTimeout(tick, preferRear ? Math.max(0, frameInterval - (performance.now() - started)) : frameInterval);
  };
  (async()=>{
   try{
    if(!window.isSecureContext)throw new Error('Camera requires HTTPS or localhost. An HTTP LAN address cannot use the webcam.');
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('This browser has no camera API. Use a current browser on localhost or HTTPS.');
    const preferredFacing = device === 'rear' ? 'environment' : 'user';
    const lens = device === 'rear' || device === 'front'
      ? { facingMode: { ideal: preferredFacing } }
      : { deviceId: { exact: device } };
    stream=await navigator.mediaDevices.getUserMedia({
      video: { ...lens, width: { ideal: 960 }, ...(limitFrame ? { frameRate: { ideal: 24, max: 30 } } : {}) },
      audio: false,
    });
    if(stopped){stream.getTracks().forEach(t=>t.stop());return;}
    const track = stream.getVideoTracks()[0];
    const facing = track?.getSettings().facingMode;
    mirror = facing ? facing === 'user' : device === 'front' || /front|selfie/i.test(track?.label || '');
    setMirrored(mirror);
    const available = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    if(stopped)return;
    setDevices(available.filter(d=>d.kind==='videoinput'));
    if(video.current){video.current.srcObject=stream;await video.current.play();}
    if(stopped)return;
    setCaptureReady(true);setError('');if(analyzesFrames)void tick();
   }catch(e){if(stopped)return;const name=(e as DOMException).name;setError(name==='NotAllowedError'?'Camera permission denied. Allow camera access in your browser settings.':name==='NotFoundError'?'No camera found. Connect a webcam and retry.':name==='NotReadableError'?'Camera is in use. Close other camera apps and retry.':(e as Error).message);setRunning(false);}
  })();
  return()=>{stopped=true;controller.abort();if(timer)clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null;};
 },[running,device,disabled,analyzesFrames,frameInterval,preferRear,limitFrame]);
 const deviceControl = <label className="min-w-0 flex-1 text-xs font-medium text-text-muted">{previewControls ? 'Camera' : 'Camera device'}<select className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-text" value={device} onChange={e=>{const canvas=overlay.current;canvas?.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);setFps(0);onCameraChange?.();setDevice(e.target.value);}}><option value="rear">Rear camera{!previewControls && ' (if available)'}</option><option value="front">Front camera{!previewControls && ' (if available)'}</option>{devices.map(d=><option key={d.deviceId} value={d.deviceId}>{d.label||'Camera'}</option>)}</select></label>;
 const cameraToggle = <button type="button" disabled={disabled}
   className={`min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 ${(cameraOptions || previewControls) && running ? 'border border-border bg-surface text-text' : 'bg-primary text-primary-foreground'}`}
   onClick={()=>{const canvas=overlay.current;canvas?.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);setError('');setMessage('');setQuality(undefined);setValid(false);onCameraChange?.();setRunning(!running);}}>
   {running?'Stop camera':error?'Retry camera':'Start camera'}
 </button>;
 const captureButton = onCapture && running && <button type="button" disabled={disabled||!captureReady||captureBusy}
   className={`min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 ${cameraOptions ? 'bg-primary text-primary-foreground' : 'border border-border'}`}
   onClick={capture}>{captureBusy ? 'Working…' : captureLabel}</button>;
 return <section className="space-y-3">
 {!cameraOptions && !previewControls && <div className="flex flex-wrap items-end gap-3">{cameraToggle}{secondaryAction}{deviceControl}</div>}
 <div className="relative">
 {(!compact || running || previewControls) && <div className={`relative overflow-hidden rounded-xl ${previewControls && !captureReady ? 'border border-dashed border-border bg-surface-muted' : 'bg-camera-canvas'}`}>
   <video ref={video} aria-label={mirrored ? 'Mirrored camera preview' : 'Camera preview'} playsInline muted
     className={`block w-full ${mirrored ? '-scale-x-100' : ''} ${running ? (containedPreview ? 'h-auto max-h-[42dvh] object-contain' : 'h-auto') : previewControls ? 'h-48 sm:h-56' : cameraOptions ? 'h-36' : 'aspect-video h-auto'}`}/>
   <canvas ref={overlay} className={`pointer-events-none absolute inset-0 h-full w-full ${containedPreview ? 'object-contain' : ''}`}/>
   {running
     ? showGuide && <div className={`pointer-events-none absolute left-1/2 top-1/2 h-3/4 w-1/3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed ${valid?'border-success':'border-on-solid/50'}`}/>
     : <div className={`absolute inset-0 flex flex-col items-center justify-center gap-1 p-4 text-center ${previewControls || cameraOptions ? 'text-text' : 'text-on-solid'}`}>
       {previewControls && <span className="mb-1 grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><Camera size={20} aria-hidden="true" /></span>}
       <span className="text-sm font-semibold">Camera is off</span>
       <span className={`max-w-xs text-xs leading-relaxed ${cameraOptions || previewControls ? 'text-text-muted' : 'text-camera-muted'}`}>
         {previewControls ? 'Start the camera when you’re ready to check a match.' : cameraOptions ? 'Start your camera or upload a photo.' : 'Start your camera when ready. Your browser will ask for permission.'}
       </span>
     </div>}
   {previewControls && running && <span className="absolute left-3 top-3 rounded-md bg-black/75 px-2.5 py-1 text-xs font-medium text-white">{captureReady ? 'Live' : 'Starting camera…'}</span>}
   {analyzesFrames&&!compact&&!previewControls&&<span className="absolute bottom-3 left-3 rounded-md bg-scrim/70 px-2 py-1 font-mono text-xs text-on-solid">{running?fps.toFixed(1):'0'} analysis FPS{mirrored ? ' · mirrored' : ''}</span>}
 </div>}
 </div>
 {previewControls && <div className="flex flex-wrap items-end gap-2">{deviceControl}{cameraToggle}{captureButton}</div>}
 {!previewControls && (cameraOptions
   ? <div className="flex flex-wrap items-center gap-2">{captureButton}{cameraToggle}{secondaryAction}</div>
   : captureButton)}
 {message&&(!compact||running)&&<p role="status" className="rounded-lg border border-primary/20 bg-primary/10 p-3 text-sm text-text">{message}</p>}{error&&<p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
 {cameraOptions && <details className="rounded-xl border border-border px-3">
   <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-medium text-text-muted">Camera settings <ChevronDown size={16} aria-hidden="true" /></summary>
   <div className="space-y-3 pb-3">{deviceControl}{cameraOptions}</div>
 </details>}
 {quality&&<dl className="grid grid-cols-2 gap-3">{[['Sharpness',quality.blur],['Brightness',quality.brightness]].map(([label,value])=><div key={label} className="rounded-lg bg-surface-muted p-3"><dt className="text-xs text-text-muted">{label}</dt><dd className="mt-1 font-mono text-sm text-text">{typeof value==='number'?value.toFixed(0):'—'}</dd></div>)}</dl>}
 {analyzesFrames&&!compact&&!previewControls&&<p className="text-xs leading-relaxed text-text-muted">Frames pause while this tab is hidden. Stop camera to release it.</p>}</section>;
}
