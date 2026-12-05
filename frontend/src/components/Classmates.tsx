import WordEditor from './WordEditor';
import SpreadsheetEditor from './SpreadsheetEditor';
import { GroupDialog, groupPath, type Room } from './ChatGroups';
import { StudentAvatar } from './ui/StudentAvatar';
import { FormEvent, Fragment, useEffect, useRef, useState } from 'react';
import { apiClient, getAccessToken } from '../services/api';
import { formatApiErrorMessage } from '../utils/apiError';
import { ArrowLeft, BookOpen, ClipboardList, FileText, MessageCircle, Paperclip, Search, Send, Star, Users, X } from 'lucide-react';
import ClassroomBoard from './ClassroomBoard';
import { Button, Modal } from './ui';
import ChatAttachment, { type OfficeField } from './ChatAttachment';
import './whatscat.css';

type Peer = { id: string; roll_number: string; first_name: string; last_name: string; can_chat: boolean; avatar_url?: string | null };
type Directory = { department: string; class_name: string; section: string; students: Peer[] };
type InboxItem = { peer_id: string; body: string; filename?: string; created_at: string };
type ChatFilter = 'All' | 'Favorites' | 'Groups';
const sections = [
  { id: 'stream', label: 'Class feed', icon: BookOpen },
  { id: 'assignments', label: 'Assignments', icon: ClipboardList },
  { id: 'notes', label: 'Notes', icon: FileText },
] as const;
type Section = typeof sections[number]['id'];
type Message = { id: string; body: string; mine: boolean; created_at: string; filename?: string; author?: string };
const name = (peer: Peer) => peer.first_name + ' ' + peer.last_name;

function Chat({ room, manage, title, conversation, peer, close, favorite, toggleFavorite }: { room?: Room; manage?: () => void; title: string; conversation: string; peer?: Peer; close: () => void; favorite: boolean; toggleFavorite: () => void }) {
  const group = !peer;
  const [classOpen, setClassOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>();
  const [draft, setDraft] = useState('');
  const [messageSearch, setMessageSearch] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const attachmentInput = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [sending, setSending] = useState(false);
  const [editor, setEditor] = useState<{ message: Message; fields: OfficeField[] }>();
  const [officeBusy, setOfficeBusy] = useState(false);
  const [officeError, setOfficeError] = useState('');
  const [revision, refresh] = useState(0);
  const path = conversation + '/messages';

  useEffect(() => {
    let stopped = false;
    let retry = 1000;
    let timer: number;
    let socket: WebSocket | undefined;
    function connect() {
      const token = getAccessToken();
      if (!token || stopped) return;
      const base = new URL(apiClient.defaults.baseURL || '/api/v1', location.origin);
      base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
      base.pathname += '/whatscat/live/' + (conversation.startsWith(groupPath) ? 'group' : group ? 'class' : 'private') + '/' + conversation.split('/').pop();
      const connection = new WebSocket(base);
      socket = connection;
      connection.onopen = () => connection.send(token);
      connection.onmessage = event => {
        if (stopped) return;
        const { type } = JSON.parse(event.data);
        if (type === 'ready') retry = 1000;
        if (type === 'message.new' || type === 'ready') refresh(value => value + 1);
      };
      connection.onclose = () => {
        if (!stopped) {
          timer = window.setTimeout(connect, retry);
          retry = Math.min(30000, retry * 2);
        }
      };
    }
    connect();
    return () => { stopped = true; window.clearTimeout(timer); socket?.close(); };
  }, [conversation, group]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        const { data } = await apiClient.get<Message[]>(path, { signal: controller.signal });
        if (!controller.signal.aborted) { setMessages(data); setError(''); }
      } catch (reason) {
        if (!controller.signal.aborted) setError(formatApiErrorMessage(reason, 'Could not load messages.'));
      }
      if (!controller.signal.aborted) timer = window.setTimeout(load, 3000);
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [path, revision]);

  useEffect(() => {
    if (followLatest.current && transcript.current) {
      transcript.current.scrollTop = transcript.current.scrollHeight;
    }
  }, [messages]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    setActionError('');
    try {
      const { data } = await apiClient.post<Message>(path, { body: draft });
      followLatest.current = true;
      setMessages(previous => [...(previous || []).filter(message => message.id !== data.id), data]);
      setDraft('');
      refresh(value => value + 1);
    } catch (reason) {
      setActionError(formatApiErrorMessage(reason, 'Could not send your message.'));
    } finally {
      setSending(false);
    }
  }

  const [upload, setUpload] = useState('');
  const uploadController = useRef<AbortController>();
  const [retryFiles, setRetryFiles] = useState<File[]>([]);
  useEffect(() => () => uploadController.current?.abort(), []);

  async function attach(files: File[]) {
    const controller = new AbortController();
    uploadController.current = controller;
    setRetryFiles([]);
    setActionError('');
    setSending(true);
    const failed: File[] = [];
    for (const [index, file] of files.entries()) {
      if (controller.signal.aborted) break;
      const label = (index + 1) + '/' + files.length + ' · ' + file.name;
      setUpload(label);
      if (!file.size || file.size > 10 * 1024 * 1024) {
        setActionError('Skipped empty files or files larger than 10 MB.');
        continue;
      }
      const form = new FormData();
      form.append('file', file);
      try {
        await apiClient.post(conversation + '/attachments', form, {
          signal: controller.signal,
          onUploadProgress: event => {
            if (event.total) setUpload(label + ' · ' + Math.round(event.loaded * 100 / event.total) + '%');
          },
        });
        followLatest.current = true;
        refresh(value => value + 1);
      } catch (reason) {
        if (!controller.signal.aborted) {
          failed.push(file);
          setActionError(formatApiErrorMessage(reason, 'Could not upload the file.'));
        }
      }
    }
    setRetryFiles(failed);
    setUpload('');
    setSending(false);
  }

  async function download(message: Message) {
    try {
      const { data } = await apiClient.get<Blob>(conversation + '/attachments/' + message.id, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = message.filename || 'attachment';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setActionError(formatApiErrorMessage(reason, 'Could not download the file.'));
    }
  }

  const officePath = (message: Message) => conversation + '/attachments/' + message.id + '/office';
  async function saveOffice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || officeBusy) return;
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(editor.fields.flatMap((field, index) => {
      if (field.word?.editable === false || field.excel?.editable === false) return [];
      const next = String(form.get(String(index)) ?? field.value);
      return next === field.value ? [] : [[index, next]];
    }));
    await sendOffice(fields);
  }

  async function sendOffice(fields: Record<string, string>, formats = {}) {
    if (!editor || officeBusy) return;
    if (!Object.keys(fields).length && !Object.keys(formats).length) {
      setOfficeError('Make a change before sending a copy.');
      return;
    }
    setOfficeBusy(true);
    setOfficeError('');
    try {
      await apiClient.post(officePath(editor.message), { fields, formats });
      setEditor(undefined);
      followLatest.current = true;
      refresh(value => value + 1);
    } catch (reason) {
      setOfficeError(formatApiErrorMessage(reason, 'Could not send the edited copy.'));
    } finally {
      setOfficeBusy(false);
    }
  }

  const searchTerm = messageSearch?.trim().toLocaleLowerCase();
  const visibleMessages = searchTerm ? messages?.filter(message =>
    [message.body, message.filename].some(text => text?.toLocaleLowerCase().includes(searchTerm))) : messages;

  return <section className="whatscat-thread flex min-h-0 min-w-0 flex-col" aria-label={group ? 'Class group chat' : 'Private conversation'}>
    <header className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
      <Button variant="secondary" className="min-h-11 !w-11 shrink-0 !px-0 md:hidden" aria-label="Back to messages" onClick={close}><ArrowLeft size={18} /></Button>
      {group ? <Initials label={title} /> : <StudentAvatar name={title} avatarUrl={peer?.avatar_url} size="lg" />}
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-semibold">{title}</h2>
        <p className="text-sm text-text-muted">{peer ? 'Private chat · Roll ' + peer.roll_number : room?.kind ? room.kind + ' group' : 'Visible to everyone in your class'}</p>
      </div>
      <Button variant="secondary" aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={favorite}
        className="min-h-11 !w-11 shrink-0 !px-0" onClick={toggleFavorite}><Star size={18} fill={favorite ? 'currentColor' : 'none'} /></Button>
      <Button variant="secondary" aria-label="Search messages" aria-expanded={messageSearch !== null}
        className="min-h-11 !w-11 shrink-0 !px-0" onClick={() => setMessageSearch(messageSearch === null ? '' : null)}><Search size={18} /></Button>
    </header>
    {room?.kind && <Button variant="ghost" onClick={manage}>Group details</Button>}
    {group && !room?.kind && <div className="border-b border-border px-3 py-1">
      <Button variant="ghost" onClick={() => setClassOpen(true)}><BookOpen size={16} /> Class posts and assignments</Button>
      {classOpen && <Modal isOpen title={title} maxWidth="2xl" onClose={() => setClassOpen(false)}>
        <ClassroomBoard classId={conversation.split('/').pop()} />
      </Modal>}
    </div>}
    {messageSearch !== null && <div className="flex gap-2 border-b border-border bg-surface p-2">
      <input autoFocus type="search" aria-label="Search loaded messages" placeholder="Search loaded messages"
        className="min-w-0 flex-1 rounded-lg border border-border bg-surface-muted px-3"
        value={messageSearch} onChange={event => setMessageSearch(event.target.value)}
        onKeyDown={event => { if (event.key === 'Escape') setMessageSearch(null); }} />
      <Button variant="secondary" aria-label="Close message search" onClick={() => setMessageSearch(null)}><X size={18} /></Button>
    </div>}
    {error && <div role="alert" className="px-4 py-2 text-sm text-danger">{error} <button className="underline" onClick={() => refresh(value => value + 1)}>Retry</button></div>}
    <div ref={transcript} role="log" aria-label="Messages"
      onScroll={event => {
        const panel = event.currentTarget;
        followLatest.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 80;
      }}
      className="whatscat-transcript overflow-y-auto overscroll-contain">
      <div className="whatscat-messages">
      {!messages ? !error && <p role="status" className="text-text-muted">Loading messages…</p> : !messages.length &&
        <p className="py-10 text-center text-sm text-text-muted">{group ? 'No group messages yet. Send the first message to your class.' : 'Start a conversation or share a file using the attachment button.'}</p>}
      {searchTerm && messages?.length && !visibleMessages?.length ? <p className="text-sm text-text-muted">No matches in loaded messages.</p> : null}
      {visibleMessages?.map((message, index) => {
        const date = new Date(message.created_at);
        const previous = visibleMessages[index - 1];
        const newDay = !previous || new Date(previous.created_at).toDateString() !== date.toDateString();
        const grouped = !newDay && previous.mine === message.mine && previous.author === message.author;
        return <Fragment key={message.id}>
          {newDay && <div className="chat-day">
            {date.toDateString() === new Date().toDateString() ? 'Today' : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
          </div>}
          <article className={`chat-bubble ${message.mine ? 'chat-bubble-sent' : ''} ${grouped ? 'chat-bubble-grouped' : ''}`}>
            <span className={group && !message.mine && !grouped ? "mb-1 block text-xs font-semibold text-primary" : "sr-only"}>{message.mine ? "You" : message.author || title}</span>
            {message.filename ? <ChatAttachment filename={message.filename} details={`${message.mine ? 'You' : message.author || title} · ${date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`} path={conversation + '/attachments/' + message.id}
              onDownload={() => void download(message)} onEdit={group ? undefined : fields => {
                setOfficeError('');
                setEditor({ message, fields });
              }} /> : <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.body}</p>}
            <time className="chat-time" dateTime={message.created_at}>{date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
          </article>
        </Fragment>;
      })}
      </div>
    </div>
    {room?.restricted && !room.admin ? <p className="p-3 text-center text-sm text-text-muted">Only admins can send messages. Administrators can review messages.</p> : <form onSubmit={send} className="whatscat-composer border-t border-border bg-surface p-2 sm:px-4 sm:py-3">
      {actionError && <p role="alert" className="mb-2 text-sm text-danger">{actionError}</p>}
      <div className="flex items-end gap-2">
        <input ref={attachmentInput} hidden multiple type="file" onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void attach(files);
        }} />
        <Button type="button" variant="secondary" className="min-h-11 !w-11 shrink-0 !px-0" aria-label="Attach notes or a file up to 10 MB"
          title="Attach notes or a file up to 10 MB" disabled={sending} onClick={() => attachmentInput.current?.click()}><Paperclip size={18} /></Button>
        <label className="min-w-0 flex-1"><span className="sr-only">Message</span>
          <textarea rows={1} className="block min-h-11 w-full resize-none rounded-xl border border-border bg-surface-muted px-3 py-2.5 text-base sm:text-sm"
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Write a message" maxLength={2000} value={draft} disabled={sending} onChange={event => setDraft(event.target.value)} />
        </label>
        <Button type="submit" className="min-h-11 !w-11 shrink-0 !rounded-full !px-0" aria-label="Send message" disabled={sending || !draft.trim()}><Send size={18} /></Button>
      </div>
      {upload && <div className="flex items-center gap-2 text-sm"><span role="status" className="min-w-0 flex-1 truncate">{upload}</span>
        <Button type="button" variant="ghost" onClick={() => uploadController.current?.abort()}>Cancel</Button></div>}
      {!!retryFiles.length && <Button type="button" variant="secondary" disabled={sending} onClick={() => void attach(retryFiles)}>Retry failed uploads</Button>}
      {sending && !upload && <p role="status" className="mt-2 text-sm text-text-muted">Sending…</p>}
      <p className="mt-2 text-xs text-text-muted">Administrators can review messages.</p>
    </form>}
    {editor && (editor.fields[0]?.word ? <WordEditor fields={editor.fields} filename={editor.message.filename || 'Document'}
      busy={officeBusy} error={officeError} onSave={sendOffice} onClose={() => setEditor(undefined)} />
      : editor.fields[0]?.excel ? <SpreadsheetEditor fields={editor.fields} filename={editor.message.filename || 'Workbook'}
      busy={officeBusy} error={officeError} onSave={sendOffice} onClose={() => setEditor(undefined)} /> : <Modal isOpen title="Edit an Office copy" subtitle={editor.message.filename}
      onClose={() => { if (!officeBusy) setEditor(undefined); }}>
      <form onSubmit={saveOffice} className="space-y-3">
        <p className="text-sm text-text-muted">Changes are sent as a new copy. Fields with unsupported content are read-only.</p>
        {editor.fields.map((field, index) => <label key={index} className="block text-sm">
          {field.label}
          <textarea rows={2} name={String(index)} defaultValue={field.value} maxLength={10000} readOnly={field.word?.editable === false || field.excel?.editable === false} disabled={officeBusy}
            className="mt-1 block w-full rounded-lg border border-border bg-surface-muted px-3 py-2" />
        </label>)}
        {officeError && <p role="alert" className="text-sm text-danger">{officeError}</p>}
        <Button type="submit" disabled={officeBusy}>{officeBusy ? 'Sending…' : 'Send edited copy'}</Button>
      </form>
    </Modal>)}
  </section>;
}

function Initials({ label }: { label: string }) {
  return <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
    {label.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}
  </span>;
}

export function Classmates({ role, accountId, selection, onSelectionHandled }: {
  role: string; accountId: string; selection?: { peerId: string }; onSelectionHandled?: () => void;
}) {
  const canCreateGroup = role === 'ADMIN' || role === 'FACULTY';
  const [groups, setGroups] = useState<{ id: string; name: string }[]>();
  const [groupError, setGroupError] = useState('');
  const [groupAttempt, retryGroups] = useState(0);
  const [group, setGroup] = useState<Room>();
  const [custom, setCustom] = useState<Room[]>([]);
  const [dialog, setDialog] = useState<"new" | "manage">();
  const [revision, reload] = useState(0);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' &&
        searchInput.current?.offsetWidth && !document.querySelector('dialog[open], [aria-modal="true"]')) {
        event.preventDefault();
        searchInput.current.focus();
        searchInput.current.select();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  const [filter, setFilter] = useState<ChatFilter>('All');
  const favoritesKey = 'sams-whatscat-favorites:' + accountId;
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(favoritesKey) || '[]');
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id];
    setFavorites(next);
    try { localStorage.setItem(favoritesKey, JSON.stringify(next)); } catch { /* Current tab stays usable. */ }
  }
  const [peer, setPeer] = useState<Peer>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    if (role !== 'STUDENT') return;
    setError('');
    apiClient.get<Directory>('/student-portal/classmates', { signal: controller.signal })
      .then(({ data }) => setDirectory(data))
      .catch(reason => {
        if (!controller.signal.aborted) setError(formatApiErrorMessage(reason, 'Unable to load classmates.'));
      });
    return () => controller.abort();
  }, [attempt, role]);

  useEffect(() => {
    if (groups) return;
    const controller = new AbortController();
    setGroupError('');
    apiClient.get<{ classes: { id: string; name: string }[] }>('/classroom', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setGroups(data.classes); })
      .catch(reason => {
        if (!controller.signal.aborted) setGroupError(formatApiErrorMessage(reason, 'Unable to load class groups.'));
      });
    return () => controller.abort();
  }, [groups, groupAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    if (role !== 'STUDENT') return;
    let timer: number;
    async function loadInbox() {
      try {
        const { data } = await apiClient.get<InboxItem[]>('/student-portal/classmates/inbox', { signal: controller.signal });
        if (!controller.signal.aborted) setInbox(data);
      } catch {
        // The classmate directory can still be used when previews are unavailable.
      }
      if (!controller.signal.aborted) timer = window.setTimeout(loadInbox, 10000);
    }
    void loadInbox();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [role]);

  useEffect(() => {
    if (!selection || !directory) return;
    setGroup(undefined);
    setPeer(directory.students.find(student => student.id === selection.peerId && student.can_chat));
    onSelectionHandled?.();
  }, [selection, directory, onSelectionHandled]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        const { data } = await apiClient.get<Room[]>(groupPath, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setCustom(data);
        setGroup(previous => previous?.kind ? data.find(item => item.id === previous.id) : previous);
      } catch {
        if (!controller.signal.aborted) setGroupError('Could not load custom groups.');
      }
      if (!controller.signal.aborted) timer = window.setTimeout(load, 10000);
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [revision]);

  useEffect(() => {
    if (!location.hash.startsWith('#join/')) return;
    const code = location.hash.slice(6);
    history.replaceState(null, '', location.pathname + location.search);
    if (confirm('Join this WhatsCat group?')) apiClient.post<Room>(groupPath + '/join/' + encodeURIComponent(code))
      .then(({ data }) => { setGroup(data); reload(n => n + 1); })
      .catch(reason => setGroupError(formatApiErrorMessage(reason)));
  }, []);

  const previews = new Map<string, InboxItem>();
  for (const message of inbox) if (!previews.has(message.peer_id)) previews.set(message.peer_id, message);
  const recent = [...previews.keys()];
  const term = query.trim().toLocaleLowerCase();
  const students = (directory?.students ?? []).filter(student =>
    (student.roll_number + ' ' + name(student)).toLocaleLowerCase().includes(term) &&
    (filter !== 'Favorites' || favorites.includes('peer:' + student.id)))
    .sort((a, b) => Number(previews.has(b.id)) - Number(previews.has(a.id)) ||
      (previews.has(a.id) && previews.has(b.id) ? recent.indexOf(a.id) - recent.indexOf(b.id) : 0));
  const matchingGroups = [...custom, ...(groups ?? [])] as Room[];
  const shownGroups = matchingGroups.filter(item => item.name.toLocaleLowerCase().includes(term) &&
    (filter !== 'Favorites' || favorites.includes('group:' + item.id)));
  return <section className="mx-auto w-full max-w-[100rem]">
    <div className="whatscat-shell grid min-w-0 overflow-hidden rounded-xl border border-border bg-surface md:grid-cols-[18rem_minmax(0,1fr)] lg:grid-cols-[21rem_minmax(0,1fr)]">
      <aside aria-label="Conversations" className={`min-h-0 min-w-0 flex-col border-border md:flex md:border-r ${peer || group ? 'hidden' : 'flex'}`}>
        <div className="space-y-3 border-b border-border p-4">
          <div className="flex items-center gap-2">
            <img src="/assets/student-avatars/cat.webp" alt="" width="32" height="32" className="rounded-full" />
            <div><h1 className="text-lg font-semibold tracking-tight">WhatsCat</h1>
              {directory && <p className="text-xs text-text-muted">{directory.class_name} · Division {directory.section}</p>}</div>
          </div>
          {canCreateGroup && groups?.length ? <Button variant="secondary" onClick={() => setDialog('new')}>New group</Button> : null}
          <label className="relative block"><span className="sr-only">Search conversations</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-3.5 text-text-muted" />
            <input ref={searchInput} type="search" value={query} onChange={event => setQuery(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-border bg-surface-muted pl-9 pr-2 text-sm" placeholder="Search conversations" />
          </label>
          <div aria-label="Filter conversations" className="flex flex-wrap gap-2">
            {(['All', 'Favorites', 'Groups'] as const).map(item =>
              <button key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}
                className={`min-h-9 rounded-lg border border-border px-3 text-sm ${filter === item ? 'bg-primary/10 font-medium text-primary' : 'text-text-muted hover:bg-surface-muted'}`}>{item}</button>)}
          </div>
        </div>
        <div className="max-h-[64dvh] min-h-0 flex-1 overflow-y-auto p-2 md:max-h-none">
          {groupError && <p role="alert" className="p-2 text-sm">{groupError} <button className="underline" onClick={() => retryGroups(n => n + 1)}>Retry</button></p>}
          {error && filter !== 'Groups' && <div role="alert" className="space-y-2 p-2 text-sm"><p>{error}</p><Button onClick={() => setAttempt(value => value + 1)}>Retry</Button></div>}
          {shownGroups.map(item => <button type="button" key={item.id} aria-pressed={group?.id === item.id}
              className={`flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-muted ${group?.id === item.id ? 'bg-primary/10' : ''}`}
              onClick={() => { setPeer(undefined); setGroup(item); }}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Users size={18} /></span>
              <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-medium">{item.name}</strong><span className="block text-xs text-text-muted">{item.kind ? item.kind + ' group' : 'Class group'}</span></span>
              {favorites.includes('group:' + item.id) && <Star aria-label="Favorite" size={14} className="shrink-0 text-primary" />}
            </button>)}
          {filter !== 'Groups' && students.map(student => {
            const preview = previews.get(student.id);
            return <button type="button" key={student.id} disabled={!student.can_chat} aria-pressed={peer?.id === student.id}
              onClick={() => { setGroup(undefined); setPeer(student); }}
              className={`flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-muted disabled:opacity-65 ${peer?.id === student.id ? 'bg-primary/10' : ''}`}>
              <StudentAvatar name={name(student)} avatarUrl={student.avatar_url} size="lg" />
              <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-medium">{name(student)}</strong>
                <span className="block truncate text-xs text-text-muted">{preview?.filename
                  ? 'File · ' + preview.filename : preview?.body || `Roll ${student.roll_number}${student.can_chat ? '' : ' · Chat unavailable'}`}</span></span>
              {favorites.includes('peer:' + student.id) && <Star aria-label="Favorite" size={14} className="shrink-0 text-primary" />}
              {preview && <time dateTime={preview.created_at} className="shrink-0 text-xs text-text-muted">{new Date(preview.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</time>}
            </button>;
          })}
          {!shownGroups.length && (filter === 'Groups' || !students.length) && !groupError && !error &&
            <p className="px-2 py-3 text-sm text-text-muted">{!groups || (role === 'STUDENT' && !directory && filter !== 'Groups')
              ? 'Loading conversations…' : term ? 'No matching conversations' : filter === 'Favorites' ? 'Open a conversation and select the star to save it here.' : 'No conversations available'}</p>}
        </div>
      </aside>
      {dialog && (dialog === 'new' ? canCreateGroup : group?.kind) && <GroupDialog classes={groups ?? []} role={role} account={accountId}
        room={dialog === 'manage' ? group : undefined} close={() => setDialog(undefined)}
        changed={created => { setDialog(undefined); if (created) { setPeer(undefined); setGroup(created); } reload(n => n + 1); }} />}
      {group ? <Chat room={group} manage={() => setDialog('manage')} key={group.id} title={group.name + ' group chat'} conversation={(group.kind ? groupPath + '/' : '/classroom/') + group.id} favorite={favorites.includes('group:' + group.id)} toggleFavorite={() => toggleFavorite('group:' + group.id)} close={() => setGroup(undefined)} />
        : peer ? <Chat key={peer.id} title={name(peer)} conversation={'/student-portal/classmates/' + peer.id} peer={peer} favorite={favorites.includes('peer:' + peer.id)} toggleFavorite={() => toggleFavorite('peer:' + peer.id)} close={() => setPeer(undefined)} />
        : <div className="whatscat-transcript hidden min-h-40 place-content-center gap-2 border-t border-border p-6 text-center md:grid md:border-t-0">
          <MessageCircle size={26} className="mx-auto text-primary" aria-hidden="true" />
          <p className="font-semibold">Choose a conversation</p>
          <p className="text-sm text-text-muted">{role === 'STUDENT' ? 'Open a class group or message a classmate.' : 'Choose a class group.'}</p>
        </div>}
    </div>
  </section>;
}

export function ClassSpace() {
  const [section, setSection] = useState<Section>('stream');
  return <section className="mx-auto w-full min-w-0 max-w-6xl space-y-3 sm:space-y-4">
    <header className="border-b border-border pb-4 text-text">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Class Space</h1>
    </header>
    <nav aria-label="Class Space" className="grid grid-cols-3 gap-1 rounded-2xl border border-border bg-surface p-1.5">
      {sections.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={section === id ? 'page' : undefined}
        onClick={() => setSection(id)}
        className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-xs font-semibold sm:flex-row sm:gap-2 sm:px-2 sm:text-sm ${section === id ? 'bg-primary/10 text-primary' : 'text-text-muted hover:bg-surface-muted hover:text-text'}`}>
        <Icon size={17} className="shrink-0" aria-hidden="true" /><span>{label}</span>
      </button>)}
    </nav>
    <div className="min-w-0 rounded-2xl border border-border bg-surface">
      <ClassroomBoard embedded view={section} onNoteShared={() => setSection('notes')} />
    </div>
  </section>;
}
