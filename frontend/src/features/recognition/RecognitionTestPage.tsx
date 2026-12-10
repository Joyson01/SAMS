import { designColor } from '../../utils/designColor';
import { ChevronDown, ScanFace } from 'lucide-react';
import { useState } from 'react';
import { WebcamPanel, FrameResult } from '../../components/camera/WebcamPanel';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { cameraPhotoTypes, prepareCameraPhoto, recognitionPhotoLimits } from '../../utils/prepareCameraPhoto';

type Match={name:string;roll_number:string;similarity:number};
type Result={face_count:number;gallery_size:number;latency_ms:number;development:boolean;thresholds:{known_threshold:number;uncertain_threshold:number;margin_threshold:number};faces:{bbox:number[];bucket:string;similarity:number;quality_flags?:string[];best_match:Match|null;top_candidates:Match[]}[]};
export function RecognitionTestPage(){
 const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(''),[upload,setUpload]=useState<string|null>(null),[source,setSource]=useState<'camera'|'upload'>('camera');
 const analyze=async(blob:Blob,signal?:AbortSignal,photo=false):Promise<FrameResult>=>{const form=new FormData();form.append('file',blob,'frame.jpg');const d:Result=(await apiClient.post('/recognition/analyze-frame',form,{signal,params:{photo}})).data;setResult(d);setError('');return {message:d.gallery_size?'Recognition test only — no attendance is recorded.':'No enrolled students yet',boxes:d.faces.map((f,index)=>({bbox:f.bbox,label:`Face ${index+1}`,color:f.bucket==='VERIFIED'?designColor('overlay-success'):f.bucket==='CANDIDATE'?designColor('overlay-warning'):designColor('overlay-danger')}))};};
 const imageUpload=async(file:File)=>{try{const prepared=await prepareCameraPhoto(file, true, recognitionPhotoLimits);const response=await analyze(prepared,undefined,true);const image=new Image();const url=URL.createObjectURL(prepared);image.onload=()=>{const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d')!;ctx.drawImage(image,0,0);ctx.lineWidth=Math.max(2,image.width/250);ctx.font=`${Math.max(16,image.width/50)}px sans-serif`;for(const b of response.boxes||[]){const[x1,y1,x2,y2]=b.bbox;ctx.strokeStyle=b.color;ctx.fillStyle=b.color;ctx.strokeRect(x1,y1,x2-x1,y2-y1);ctx.fillText(b.label,x1,Math.max(20,y1-5));}setUpload(c.toDataURL('image/jpeg'));URL.revokeObjectURL(url);};image.onerror=()=>URL.revokeObjectURL(url);image.src=url;}catch(e){setError(formatApiErrorMessage(e,'Image analysis failed.'));}};
 return <div className="space-y-6 text-text"><header><h1 className="text-2xl font-semibold tracking-tight">Recognition test</h1><p className="mt-2 max-w-2xl text-sm text-text-muted">Check detection and identity matches before taking attendance. Similarity scores are not probabilities. No attendance is recorded here.</p></header>{result?.gallery_size===0&&<p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-text">No enrolled students yet. Enroll a student to test identity matching.</p>}
 <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]"><div className="min-w-0 space-y-5"><section className="rounded-xl border border-border bg-surface p-4 sm:p-5"><div className="mb-4 flex gap-2" role="tablist" aria-label="Recognition source"><button role="tab" aria-selected={source==='camera'} className={`min-h-11 rounded-lg px-4 text-sm font-medium ${source==='camera'?'bg-primary text-primary-foreground':'bg-surface-muted text-text-muted'}`} onClick={()=>setSource('camera')}>Live camera</button><button role="tab" aria-selected={source==='upload'} className={`min-h-11 rounded-lg px-4 text-sm font-medium ${source==='upload'?'bg-primary text-primary-foreground':'bg-surface-muted text-text-muted'}`} onClick={()=>setSource('upload')}>Upload image</button></div>{source==='camera'?<WebcamPanel onFrame={analyze} preferRear showGuide={false}/>:<div className="space-y-4"><label className="block rounded-xl border-2 border-dashed border-border bg-surface-muted p-6 text-sm font-medium">Choose the original classroom photo<input className="mt-4 block w-full max-w-full text-xs" type="file" accept={cameraPhotoTypes} onChange={e=>{if(e.target.files?.[0])void imageUpload(e.target.files[0]);e.target.value='';}}/></label>{upload&&<img src={upload} alt="Uploaded image with recognition boxes" className="max-h-[32rem] w-full rounded-lg object-contain"/>}</div>}</section>{error&&<p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">{error}</p>}
 {result?.development&&<section className="rounded-xl border border-border bg-surface p-5"><h2 className="font-semibold">Development thresholds</h2><p className="mt-1 text-xs text-text-muted">Changes apply to recognition thresholds on the server.</p>{(['known_threshold','uncertain_threshold','margin_threshold'] as const).map(k=><label key={k} className="mt-4 block text-sm capitalize">{k.replace(/_/g,' ')} <span className="float-right font-mono">{result.thresholds[k].toFixed(2)}</span><input aria-label={k.replace(/_/g,' ')} type="range" min={0} max={k==='margin_threshold'?0.3:1} step={0.01} value={result.thresholds[k]} className="mt-2 block min-h-6 w-full accent-primary" onChange={e=>{const thresholds={...result.thresholds,[k]:Number(e.target.value)};setResult({...result,thresholds});}} onPointerUp={()=>{void apiClient.put('/recognition/thresholds',result.thresholds).catch(e=>setError(formatApiErrorMessage(e,'Unable to update thresholds.')));}} onKeyUp={()=>{void apiClient.put('/recognition/thresholds',result.thresholds).catch(e=>setError(formatApiErrorMessage(e,'Unable to update thresholds.')));}}/></label>)}</section>}</div>
 <RecognitionResults result={result} /></div></div>;
}

function RecognitionResults({result}: {result: Result | null}) {
  const faces = result?.faces ?? [];
  const matched = faces.filter(face => face.bucket === 'VERIFIED').length;
  const review = faces.filter(face => face.bucket === 'CANDIDATE').length;
  const [filter,setFilter] = useState<'all'|'verified'|'review'|'unknown'>('all');
  const visible = faces.map((face,index) => ({face, number:index+1})).filter(({face}) =>
    filter === 'all' ||
    (filter === 'verified' && face.bucket === 'VERIFIED') ||
    (filter === 'review' && face.bucket === 'CANDIDATE') ||
    (filter === 'unknown' && !['VERIFIED','CANDIDATE'].includes(face.bucket))
  );
  const filters = [
    {id:'all', label:'All', count:faces.length},
    {id:'verified', label:'Matched', count:matched},
    {id:'review', label:'Review', count:review},
    {id:'unknown', label:'Unmatched', count:faces.length-matched-review},
  ] as const;

  return <section aria-labelledby="recognition-results" className="min-w-0 rounded-2xl border border-border bg-surface">
    <header className="px-4 py-4 sm:px-5">
      <div className="flex items-center gap-2">
        <ScanFace size={18} aria-hidden="true" className="text-primary" />
        <h2 id="recognition-results" className="font-semibold">Detected faces</h2>
      </div>
      {result && <p className="mt-1 text-sm text-text-muted">{matched} matched out of {faces.length} detected</p>}
    </header>
    {faces.length ? <>
      <div role="group" aria-label="Filter detected faces" className="flex flex-wrap gap-1.5 border-y border-border px-4 py-2 sm:px-5">
        {filters.filter(item => item.id !== 'review' || item.count > 0 || filter === 'review').map(item =>
          <button type="button" key={item.id} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}
            className={`min-h-11 rounded-lg px-2.5 text-xs font-medium motion-safe:transition-colors ${filter === item.id ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:bg-surface-muted'}`}>
            {item.label} <span className="tabular-nums">{item.count}</span>
          </button>
        )}
      </div>
      {visible.length ? <ol className="divide-y divide-border px-4 sm:px-5">
        {visible.map(({face,number}) => <li key={number}>
          <details className="group">
            <summary className="grid min-h-[3.75rem] cursor-pointer list-none grid-cols-[2.6rem_minmax(0,1fr)_auto] items-center gap-3 rounded-md py-2.5 hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
              <span className="text-xs font-medium tabular-nums text-text-muted">Face {number}</span>
              <span className="min-w-0 break-words text-sm">
                {face.bucket === 'VERIFIED'
                  ? <span className="font-semibold">{face.best_match?.name ?? 'Matched'}</span>
                  : <span className={face.bucket === 'CANDIDATE' ? 'font-medium text-warning' : 'text-text-muted'}>{face.bucket === 'CANDIDATE' ? 'Needs review' : 'No match'}</span>}
                {face.bucket === 'VERIFIED' && face.best_match?.roll_number && <span className="block text-xs text-text-muted">Roll {face.best_match.roll_number}</span>}
              </span>
              <ChevronDown size={16} aria-hidden="true" className="text-text-muted group-open:rotate-180 motion-safe:transition-transform" />
            </summary>
            <div className="mb-2 rounded-lg bg-surface-muted px-3 py-2.5 text-sm">
              <p className="flex justify-between gap-3"><span>Best similarity</span><strong className="tabular-nums">{face.similarity.toFixed(3)}</strong></p>
              {!!face.quality_flags?.length && <p className="mt-2 text-xs text-text-muted">Quality flags: {face.quality_flags.map(flag => flag.replace(/_/g,' ')).join(', ')}</p>}
              {face.top_candidates.length > 0 && <>
                <h3 className="mt-3 text-xs font-semibold">Candidate scores</h3>
                <ul className="mt-1 divide-y divide-border">
                  {face.top_candidates.map((candidate,index) => <li key={index} className="flex justify-between gap-3 py-1.5 text-xs">
                    <span className="min-w-0 break-words">{candidate.name} <span className="text-text-muted">· Roll {candidate.roll_number}</span></span>
                    <span className="shrink-0 tabular-nums">{candidate.similarity.toFixed(3)}</span>
                  </li>)}
                </ul>
              </>}
            </div>
          </details>
        </li>)}
      </ol> : <p className="p-4 text-sm text-text-muted">No faces in this category.</p>}
    </> : <p className="border-t border-border p-4 text-sm text-text-muted">{result ? 'No faces detected. Try a clearer photo or better lighting.' : 'Start the camera or upload a photo to see results.'}</p>}
    {result && <details className="border-t border-border px-4 sm:px-5">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between text-sm text-text-muted">Test details <ChevronDown size={16} aria-hidden="true" /></summary>
      <dl className="space-y-1 pb-4 text-sm text-text-muted">
        <div className="flex justify-between"><dt>Gallery size</dt><dd>{result.gallery_size}</dd></div>
        <div className="flex justify-between"><dt>Processing time</dt><dd>{Math.round(result.latency_ms)} ms</dd></div>
        <div className="flex justify-between"><dt>Match threshold</dt><dd>{result.thresholds.known_threshold}</dd></div>
      </dl>
    </details>}
  </section>;
}
