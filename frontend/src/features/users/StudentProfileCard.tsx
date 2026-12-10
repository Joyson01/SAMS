import { PageSkeleton } from '../../components/ui/Skeleton';
import { useCallback, useEffect, useState } from 'react';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { Button, Input } from '../../components/ui';
import { apiClient } from '../../services/api';
import { formatApiErrorMessage } from '../../utils/apiError';
import { cameraPhotoTypes, prepareCameraPhoto } from '../../utils/prepareCameraPhoto';

const labels = {
  full_name: 'Full name', student_id: 'Student ID', primary_email: 'Primary email', alternate_email: 'Alternate email',
  gender: 'Gender', birth_date: 'Birth date', mobile_number: 'Mobile number', residence_address: 'Residence address',
  class_name: 'Class', division: 'Division', batch: 'Batch', roll_number: 'Roll number', admission_number: 'Admission number', prn: 'PRN',
  admission_academic_year: 'Admission academic year', joined_on: 'Date of joining', status: 'Enrollment status',
  avatar_url: 'Profile picture', department:'Department', branch:'Branch', semester:'Current semester', discipline:'Discipline',
};
type Field = keyof typeof labels;
type Profile = Record<Field, string | number | null> & { biometric_consent_at: string | null; has_picture: boolean; display_name?: string };
const personal: Field[] = ['full_name','student_id','primary_email','alternate_email','gender','birth_date','mobile_number','residence_address'];
const academic: Field[] = ['class_name','batch','roll_number','department','semester','discipline','admission_academic_year','admission_number','prn'];
const editable: Field[] = ['alternate_email','gender','mobile_number','residence_address','avatar_url'];
const office: Field[] = ['birth_date','prn','admission_number','admission_academic_year'];
const dates = new Set<Field>(['birth_date','joined_on']);

function displayProfileField(field: Field, value: Profile[Field] | undefined) {
  if (value == null || value === '') return 'Not provided';
  if (field !== 'mobile_number') return value;
  const digits = String(value).replace(/\D/g, '');
  return digits.length > 6 ? digits.slice(0, 2) + '*'.repeat(digits.length - 6) + digits.slice(-4) : '*'.repeat(digits.length);
}

export function StudentProfileCard({ studentId, onSaved, portalNames }: {
  studentId?: string;
  onSaved?: () => void;
  portalNames?: { display_name?: string; name: string };
}) {
  const url = '/student-profiles/' + (studentId || 'me');
  const [profile,setProfile] = useState<Profile>();
  const [draft,setDraft] = useState<Partial<Record<Field,string>>>({});
  const [editing,setEditing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [verified,setVerified] = useState(false);
  const [picture,setPicture] = useState('');
  const [upload,setUpload] = useState<File>();
  const [pictureVersion,setPictureVersion] = useState(0);
  useEffect(()=>{
    setPicture('');
    if(!profile?.has_picture)return;
    const controller=new AbortController();
    let objectUrl='';
    apiClient.get<Blob>(url+'/picture',{responseType:'blob',signal:controller.signal}).then(({data})=>{
      if(!controller.signal.aborted){objectUrl=URL.createObjectURL(data);setPicture(objectUrl);}
    }).catch(()=>{if(!controller.signal.aborted)setError('Unable to load profile picture.');});
    return ()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[url,profile?.has_picture,pictureVersion]);
  const load = useCallback(async (signal?: AbortSignal) => {
    try { const response = await apiClient.get<Profile>(url,{signal}); if(!signal?.aborted) {setProfile(response.data); setError('');} }
    catch(e) { if(!signal?.aborted) setError(formatApiErrorMessage(e,'Unable to load profile.')); }
  },[url]);
  useEffect(()=>{ const c=new AbortController();setProfile(undefined);setEditing(false);setVerified(false);void load(c.signal);return ()=>c.abort(); },[load]);
  const fields = studentId ? [...editable,...office] : editable;
  async function save(consent = false) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const changes=Object.fromEntries(Object.entries(draft).map(([k,v])=>[k,v || null]));
      const body=new FormData();
      if(upload){body.append('file',upload);body.append('changes',JSON.stringify(changes));}
      const response = consent ? await apiClient.post<Profile>(url+'/consent',{accepted:true}) :
        upload ? await apiClient.put<Profile>(url+'/picture',body) : await apiClient.patch<Profile>(url,changes);
      if(upload){setUpload(undefined);setPictureVersion(v=>v+1);}
      setProfile(response.data);setEditing(false);setNotice(consent?'Authorization recorded.':'Profile saved.');onSaved?.();
    } catch(e) { setError(formatApiErrorMessage(e,'Unable to save profile.')); }
    finally {setBusy(false);}
  }
  const displayName = profile?.display_name || portalNames?.display_name || profile?.full_name;
  const fullName = profile?.display_name ? profile.full_name : portalNames?.name || profile?.full_name;
  return <section className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Student profile</h2>
      {profile && !editing && <Button size="sm" variant="secondary" onClick={()=>{setEditing(true);setDraft({});setUpload(undefined);setNotice('');}}>Edit profile</Button>}</div>
    {profile && <div className="flex items-center gap-3">{picture ? <img src={picture} alt="Student profile" className="h-14 w-14 shrink-0 rounded-full object-cover"/> : <StudentAvatar name={String(displayName)} avatarUrl={String(profile.avatar_url||'')} size="lg"/>}
      <div className="min-w-0 [overflow-wrap:anywhere]"><h3 className="font-semibold">{displayName}</h3><p className="text-sm text-text-muted">{[profile.class_name,profile.batch].filter(Boolean).join(' · ')}</p></div></div>}
    {error && <p role="alert" className="text-sm text-danger">{error} {!profile && <Button variant="secondary" onClick={()=>void load()}>Retry</Button>}</p>}
    {notice && <p role="status" className="text-sm text-success">{notice}</p>}
    {!profile ? !error && <PageSkeleton label="Loading profile" rows={3} /> : editing ?
      <form className="space-y-4" onSubmit={e=>{e.preventDefault();void save();}}>
        <label className="block text-sm font-medium">Upload private profile picture
          <input type="file" accept={cameraPhotoTypes} disabled={busy} className="mt-2 block max-w-full text-sm" onChange={event=>{
            const input=event.currentTarget;
            const file=input.files?.[0];
            setError('');setUpload(undefined);
            if(!file)return;
            // Phone photos are usually 3–25 MB or HEIC: convert and shrink to a profile-sized JPEG first.
            setBusy(true);
            void prepareCameraPhoto(file,true,{maxBytes:1.5*1024*1024,maxDimension:1024,maxPixels:1_000_000})
              .then(setUpload)
              .catch(reason=>{setError(reason instanceof Error?reason.message:'Could not prepare this picture.');input.value='';})
              .finally(()=>setBusy(false));
          }}/>
        </label><div className="grid gap-3 sm:grid-cols-2">{fields.map(key=>key==='avatar_url' ?
          <label key={key} className="text-sm font-medium">Profile picture<select className="mt-1 block w-full rounded-lg border border-border bg-surface px-3" value={draft[key] ?? profile[key] ?? ''} onChange={e=>setDraft({...draft,[key]:e.target.value})}>
            <option value="">Assigned avatar</option><option value="/assets/student-avatars/cat.webp">Cat</option><option value="/assets/student-avatars/otter.webp">Otter</option>
          </select></label> :
          <Input key={key} label={labels[key]} type={dates.has(key)?'date':key==='alternate_email'?'email':key==='mobile_number'?'tel':key==='admission_academic_year'?'number':'text'}
            maxLength={key==='residence_address'?500:key==='alternate_email'?255:64} pattern={key==='mobile_number'?'[+]?[0-9]{7,15}':undefined}
            value={draft[key] ?? profile[key] ?? ''} onChange={e=>setDraft({...draft,[key]:e.target.value})}/>)}</div>
        <div className="flex gap-2"><Button type="submit" loading={busy}>Save changes</Button><Button variant="secondary" disabled={busy} onClick={()=>{setEditing(false);setError('');}}>Cancel</Button></div>
      </form> :
      <>{([['Personal information',personal],['Academic information',academic]] as const).map(([title,keys])=><div key={title} className="border-t border-border pt-3"><h3 className="text-sm font-semibold text-primary">{title}</h3>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{keys.map(k=><div key={k} className="min-w-0"><dt className="text-xs text-text-muted">{labels[k]}</dt><dd className="break-words text-sm font-medium">{displayProfileField(k, k === 'full_name' ? fullName : profile[k])}</dd></div>)}</dl></div>)}</>}
    {studentId && profile && !editing && <div className="space-y-2 border-t border-border pt-3"><h3 className="text-sm font-semibold">Biometric authorization</h3>
      {profile.biometric_consent_at ? <p className="text-sm">Recorded {new Date(profile.biometric_consent_at).toLocaleDateString()}.</p> :
        <><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I verified that the student freely agreed to face registration.</label>
          <Button disabled={!verified || busy} onClick={()=>void save(true)}>Record authorization</Button></>}</div>}
  </section>;
}
