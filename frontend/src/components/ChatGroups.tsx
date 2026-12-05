import { useEffect, useState } from 'react';
import { apiClient } from '../services/api';
import { formatApiErrorMessage } from '../utils/apiError';
import { Button, Modal } from './ui';

export type Room = {
  id: string; name: string; kind?: string; admin?: boolean; restricted?: boolean;
  class_id?: string; description?: string; invite?: string;
};
type Person = { id: string; name: string; admin?: boolean };
export const groupPath = '/whatscat/groups';

export function GroupDialog({ room, classes, role, account, close, changed }: {
  room?: Room; classes: Room[]; role: string; account: string; close: () => void;
  changed: (room?: Room) => void;
}) {
  const [classId, setClassId] = useState(room?.class_id || classes[0]?.id || '');
  const [roster, setRoster] = useState<Person[]>([]);
  const [members, setMembers] = useState<Person[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState('project');
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setRoster([]);
    if (classId && (!room || room.admin)) apiClient.get<Person[]>(groupPath + '/roster/' + classId, options)
      .then(response => setRoster(response.data)).catch(() => { if (!controller.signal.aborted) setError('Unable to load class members.'); });
    if (room) apiClient.get<Person[]>(groupPath + '/' + room.id + '/members', options)
      .then(response => setMembers(response.data)).catch(() => { if (!controller.signal.aborted) setError('Unable to load this group.'); });
    return () => controller.abort();
  }, [classId, room]);
  async function submit(payload: object) {
    setBusy(true);
    setError('');
    try {
      const result = await apiClient.post<Room>(room ? groupPath + '/' + room.id + '/manage' : groupPath, payload);
      changed(room ? undefined : result.data);
    } catch (reason) {
      setError(formatApiErrorMessage(reason, 'Unable to update the group.'));
    } finally { setBusy(false); }
  }
  const input = 'block w-full rounded-lg border border-border bg-surface p-2 text-text';
  const available = roster.filter(person => !members.some(member => person.id === member.id));
  return <Modal isOpen title={room?.name || 'New group'} onClose={close}>
    {error && <p role="alert" className="text-danger">{error}</p>}
    <fieldset disabled={busy} className="min-w-0 space-y-3 text-sm">
      {!room ? <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void submit({ name: data.get('name'), description: data.get('description'), class_id: classId,
          kind, members: data.getAll('members'), restricted: data.has('restricted') });
      }}>
        <label className="block">Group name<input required maxLength={80} name="name" className={input} /></label>
        <label className="block">Description<textarea name="description" maxLength={500} className={input} /></label>
        <label className="block">Class<select required className={input} value={classId} onChange={e => setClassId(e.target.value)}>
          {classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label className="block">Group type<select className={input} value={kind} onChange={e => setKind(e.target.value)}>
          <option value="project">Project</option><option value="subject">Subject</option>
          {role !== 'STUDENT' && <option value="announcement">Announcement</option>}
        </select></label>
        {kind !== 'announcement' && <label className="block"><input type="checkbox" name="restricted" /> Only admins can send messages</label>}
        <div className="max-h-48 overflow-auto">{available.map(person => <label className="block py-2" key={person.id}>
          <input type="checkbox" name="members" value={person.id} /> {person.name}
        </label>)}</div>
        <Button type="submit" disabled={!classId}>Create group</Button>
      </form> : <>
        <p>{room.description}</p>
        {room.admin && <>
          <form className="flex gap-2" onSubmit={event => {
            event.preventDefault();
            void submit({ action: 'rename', target: new FormData(event.currentTarget).get('name') });
          }}><input className={input} aria-label="Group name" name="name" required defaultValue={room.name} maxLength={80} /><Button type="submit">Rename</Button></form>
          {room.kind !== 'announcement' && <Button variant="secondary" onClick={() => submit({ action: room.restricted ? 'open' : 'restrict' })}>
            {room.restricted ? 'Allow everyone to post' : 'Only admins can post'}
          </Button>}
          <label className="block">Class invite link<input className={input} readOnly onFocus={e => e.target.select()}
            value={location.origin + '/?page=messages#join/' + room.invite} /></label>
        </>}
        <h3 className="font-semibold">Members</h3>
        {members.map(person => <div key={person.id} className="flex flex-wrap items-center gap-2">
          <span className="flex-1">{person.name}{person.admin && ' · Admin'}</span>
          {room.admin && person.id !== account && <>
            {room.kind !== 'announcement' && <Button variant="ghost" onClick={() => submit({ action: person.admin ? 'demote' : 'promote', target: person.id })}>{person.admin ? 'Demote' : 'Promote'}</Button>}
            <Button variant="ghost" onClick={() => submit({ action: 'remove', target: person.id })}>Remove</Button>
          </>}
        </div>)}
        {room.admin && available.map(person => <div key={person.id} className="flex items-center justify-between">{person.name}
          <Button variant="ghost" onClick={() => submit({ action: 'add', target: person.id })}>Add</Button>
        </div>)}
        <Button variant="secondary" onClick={() => submit({ action: 'leave' })}>Leave group</Button>
      </>}
    </fieldset>
  </Modal>;
}
