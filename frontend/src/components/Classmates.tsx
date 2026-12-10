import { GroupDialog, groupPath, type Room } from './ChatGroups';
import { StudentAvatar } from './ui/StudentAvatar';
import { FormEvent, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { apiClient, getAccessToken } from '../services/api';
import { formatApiErrorMessage } from '../utils/apiError';
import { prepareChatAttachment } from '../utils/prepareCameraPhoto';
import { snapshotSelection } from '../utils/selectedFiles';
import { chatAttachmentMaxBytes, chatAttachmentMaxMb, maxPhotoReadBytes } from '../utils/uploadLimits';
import { ArrowLeft, BookOpen, MessageCircle, Paperclip, Search, Send, Star, Users, X } from 'lucide-react';
import { Button, Modal } from './ui';
import type { OfficeField } from './ChatAttachment';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { useDebouncedValue } from '../utils/useDebouncedValue';
import './whatscat.css';

const ClassroomBoard = lazy(() => import('./ClassroomBoard'));
const WordEditor = lazy(() => import('./WordEditor'));
const SpreadsheetEditor = lazy(() => import('./SpreadsheetEditor'));
const ChatAttachment = lazy(() => import('./ChatAttachment'));

type Peer = { id: string; roll_number: string; first_name: string; last_name: string; can_chat: boolean; avatar_url?: string | null };
type Directory = { department: string; class_name: string; section: string; students: Peer[] };
type InboxItem = { peer_id: string; body: string; filename?: string; created_at: string };
type ChatFilter = 'All' | 'Favorites' | 'Groups';
type Message = { id: string; body: string; mine: boolean; created_at: string; filename?: string; author?: string };
const name = (peer: Peer) => peer.first_name + ' ' + peer.last_name;

const noMessages: Message[] = [];

const ChatTranscript = memo(function ChatTranscript({
  messages, query, title, group, conversation, error, followLatest, onDownload, onEdit,
}: {
  messages?: Message[];
  query: string;
  title: string;
  group: boolean;
  conversation: string;
  error: boolean;
  followLatest: MutableRefObject<boolean>;
  onDownload: (message: Message) => void;
  onEdit?: (message: Message, fields: OfficeField[]) => void;
}) {
  const transcript = useRef<HTMLDivElement>(null);
  const scrollInputUntil = useRef(0);
  const [previewedId, setPreviewedId] = useState<string>();
  const settledQuery = useDebouncedValue(query.trim().toLocaleLowerCase());
  const searchTerm = query ? settledQuery : '';
  const visibleMessages = useMemo(() => {
    const history = messages ?? noMessages;
    return searchTerm ? history.filter(message =>
      [message.body, message.filename].some(text => text?.toLocaleLowerCase().includes(searchTerm)),
    ) : history;
  }, [messages, searchTerm]);
  const windowed = visibleMessages.length > 24;
  const rows = useVirtualizer({
    count: visibleMessages.length,
    getScrollElement: () => transcript.current,
    getItemKey: index => visibleMessages[index].id,
    estimateSize: index => {
      const message = visibleMessages[index];
      return message.filename ? 132 : 48 + 20 * Math.max(1, Math.ceil(message.body.length / 45));
    },
    rangeExtractor: range => {
      const previewIndex = previewedId ? visibleMessages.findIndex(message => message.id === previewedId) : -1;
      return previewIndex === -1 ? defaultRangeExtractor(range) : defaultRangeExtractor({
        ...range, startIndex: Math.min(range.startIndex, previewIndex), endIndex: Math.max(range.endIndex, previewIndex),
      });
    },
    overscan: 6,
    enabled: windowed,
  });
  // Let the bottom anchor handle size changes while following new messages.
  // While reading earlier messages, preserve the currently visible region.
  rows.shouldAdjustScrollPositionOnItemSizeChange = (item, _, instance) =>
    !followLatest.current && item.start < (instance.scrollOffset ?? 0);
  const virtualRows = rows.getVirtualItems();
  const totalSize = rows.getTotalSize();
  const latest = visibleMessages.at(-1)?.id;
  const previousSearch = useRef(searchTerm);
  useLayoutEffect(() => {
    const panel = transcript.current;
    if (!panel) return;
    if (searchTerm !== previousSearch.current) {
      previousSearch.current = searchTerm;
      followLatest.current = !searchTerm;
      scrollInputUntil.current = 0;
      if (searchTerm) panel.scrollTop = 0;
    }
    if (!followLatest.current || searchTerm) return;

    panel.scrollTop = panel.scrollHeight;
    // The first pass renders estimated heights. Once its measurements have
    // painted, keep the last message pinned to the actual bottom.
    const settled = window.setTimeout(() => {
      if (followLatest.current && performance.now() > scrollInputUntil.current) {
        panel.scrollTop = panel.scrollHeight;
      }
    }, 80);
    return () => window.clearTimeout(settled);
  }, [followLatest, latest, searchTerm, totalSize, visibleMessages]);

  useEffect(() => {
    const panel = transcript.current;
    if (!panel || !window.ResizeObserver) return;
    const observer = new ResizeObserver(() => {
      if (followLatest.current && !searchTerm && performance.now() > scrollInputUntil.current) {
        panel.scrollTop = panel.scrollHeight;
      }
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [followLatest, searchTerm]);

  const handleScrollInput = () => { scrollInputUntil.current = performance.now() + 1000; };

  return <div ref={transcript} role="log" aria-label="Messages" tabIndex={0}
      onWheel={handleScrollInput} onTouchMove={handleScrollInput}
      onPointerDown={handleScrollInput} onKeyDown={handleScrollInput}
      onScrollCapture={event => {
        if (event.target !== event.currentTarget) return;
        const panel = event.currentTarget;
        // Measurements can move the scroll offset even without a gesture.
        if (performance.now() > scrollInputUntil.current) return;
        followLatest.current = !searchTerm && panel.scrollHeight - panel.scrollTop - panel.clientHeight < 80;
      }}
      className="whatscat-transcript overflow-y-auto overscroll-contain [overflow-anchor:none]">
      <div className="whatscat-messages">
      {!messages ? !error && <p role="status" className="text-text-muted">Loading messages…</p> : !messages.length &&
        <p className="py-10 text-center text-sm text-text-muted">{group ? 'No group messages yet. Send the first message to your class.' : 'Start a conversation or share a file using the attachment button.'}</p>}
      {searchTerm && messages?.length && !visibleMessages.length ? <p className="text-sm text-text-muted">No matches in loaded messages.</p> : null}
      <div className="relative w-full" style={windowed ? { height: totalSize } : undefined}>
      <div className={windowed ? 'absolute inset-x-0 top-0' : undefined}
        style={windowed ? { transform: `translateY(${virtualRows[0]?.start ?? 0}px)` } : undefined}>
      {(windowed ? virtualRows.map(row => row.index) : visibleMessages.map((_, index) => index)).map(index => {
        const message = visibleMessages[index];
        const date = new Date(message.created_at);
        const previous = visibleMessages[index - 1];
        const newDay = !previous || new Date(previous.created_at).toDateString() !== date.toDateString();
        const grouped = !newDay && previous.mine === message.mine && previous.author === message.author;
        return <div className="flex min-w-0 flex-col" key={message.id} data-index={index}
          ref={windowed ? rows.measureElement : undefined}>
          {newDay && <div className="chat-day">
            {date.toDateString() === new Date().toDateString() ? 'Today' : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
          </div>}
          <article className={`chat-bubble ${message.mine ? 'chat-bubble-sent' : ''} ${grouped ? 'chat-bubble-grouped' : ''}`}>
            <span className={group && !message.mine && !grouped ? "mb-1 block text-xs font-semibold text-primary" : "sr-only"}>{message.mine ? "You" : message.author || title}</span>
            {message.filename ? <Suspense fallback={<span className="block break-all">{message.filename}</span>}><ChatAttachment filename={message.filename} details={`${message.mine ? 'You' : message.author || title} · ${date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`} path={conversation + '/attachments/' + message.id}
              onDownload={() => onDownload(message)} onEdit={onEdit ? fields => onEdit(message, fields) : undefined}
              onPreviewChange={opened => setPreviewedId(opened ? message.id : undefined)} /></Suspense> : <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.body}</p>}
            <time className="chat-time" dateTime={message.created_at}>{date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
          </article>
        </div>;
      })}
      </div>
      </div>
      </div>
    </div>;
});

function Chat({ room, manage, title, conversation, peer, close, favorite, toggleFavorite }: { room?: Room; manage?: () => void; title: string; conversation: string; peer?: Peer; close: () => void; favorite: boolean; toggleFavorite: () => void }) {
  const group = !peer;
  const [classOpen, setClassOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>();
  const [draft, setDraft] = useState('');
  const [messageSearch, setMessageSearch] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const attachmentInput = useRef<HTMLInputElement>(null);
  const followLatest = useRef(true);
  const [sending, setSending] = useState(false);
  const [editor, setEditor] = useState<{ message: Message; fields: OfficeField[] }>();
  const [officeBusy, setOfficeBusy] = useState(false);
  const [officeError, setOfficeError] = useState('');
  const [revision, refresh] = useState(0);
  const path = conversation + '/messages';
  const socketReady = useRef(false);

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
        if (type === 'ready') { retry = 1000; socketReady.current = true; }
        if (type === 'message.new' || type === 'ready') refresh(value => value + 1);
      };
      connection.onclose = () => {
        if (!stopped) {
          if (socketReady.current) refresh(value => value + 1);
          socketReady.current = false;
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
        if (!controller.signal.aborted) {
          setMessages(previous => previous?.length === data.length && data.every((next, index) => {
            const old = previous[index];
            return old.id === next.id && old.body === next.body && old.filename === next.filename
              && old.created_at === next.created_at && old.author === next.author && old.mine === next.mine;
          }) ? previous : data);
          setError('');
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(formatApiErrorMessage(reason, 'Could not load messages.'));
      }
      if (!controller.signal.aborted) timer = window.setTimeout(load, socketReady.current ? 15000 : 3000);
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [path, revision]);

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

  const [dragging, setDragging] = useState(false);
  const canPost = !(room?.restricted && !room.admin);

  /** Read picked or dropped files at once (see readSelectedFile), then upload them. */
  async function addFiles(list: File[]) {
    if (sending || !list.length) return;
    setActionError('');
    setRetryFiles([]);
    setSending(true);
    setUpload('Reading ' + (list.length === 1 ? list[0].name : list.length + ' files') + '…');
    const photo = (file: File) => /^image\//.test(file.type) || /\.(jpe?g|png|webp|hei[cf])$/i.test(file.name);
    const picked = await snapshotSelection(list, file => photo(file) ? maxPhotoReadBytes : chatAttachmentMaxBytes);
    const errors = picked.flatMap(item => item.error ? [item.error] : []);
    if (errors.length) setActionError(errors.join(' '));
    const ready = picked.flatMap(item => item.file ? [item.file] : []);
    if (ready.length) await attach(ready, !errors.length);
    else { setUpload(''); setSending(false); }
  }

  async function attach(files: File[], clearError = true) {
    const controller = new AbortController();
    uploadController.current = controller;
    setRetryFiles([]);
    if (clearError) setActionError('');
    setSending(true);
    const failed: File[] = [];
    for (const [index, original] of files.entries()) {
      if (controller.signal.aborted) break;
      const label = (index + 1) + '/' + files.length + ' · ' + original.name;
      setUpload(label);
      let file = original;
      try {
        // Phone photos are often 10–25 MB or HEIC: convert and shrink them before checking the limit.
        file = await prepareChatAttachment(original);
      } catch (reason) {
        setActionError(original.name + ': ' + (reason instanceof Error ? reason.message : 'Could not prepare this photo.'));
        continue;
      }
      if (controller.signal.aborted) break;
      if (!file.size || file.size > chatAttachmentMaxBytes) {
        setActionError(original.name + (file.size
          ? ` is ${(file.size / 1024 / 1024).toFixed(1)} MB. Photos are resized automatically; other files must be ${chatAttachmentMaxMb} MB or less. Try a compressed PDF or a smaller export.`
          : ' is empty.'));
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

  const download = useCallback(async (message: Message) => {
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
  }, [conversation]);

  const editAttachment = useCallback((message: Message, fields: OfficeField[]) => {
    setOfficeError('');
    setEditor({ message, fields });
  }, []);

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

  return <section className={'whatscat-thread relative flex min-h-0 min-w-0 flex-col' + (dragging ? ' ring-2 ring-inset ring-primary' : '')}
    aria-label={group ? 'Class group chat' : 'Private conversation'}
    onDragOver={event => { if (canPost && !sending && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={event => { if (!dragging) return; event.preventDefault(); setDragging(false); void addFiles(Array.from(event.dataTransfer.files)); }}>
    {dragging && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-scrim/40 text-sm font-semibold text-text">
      <span className="rounded-xl border border-primary bg-surface px-4 py-3 shadow-lg">Drop to attach · up to {chatAttachmentMaxMb} MB each</span></div>}
    <header className="whatscat-thread-header flex items-center gap-2 border-b border-border bg-surface px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
      <Button variant="secondary" className="whatscat-thread-action min-h-11 !w-11 shrink-0 !px-0 md:hidden" aria-label="Back to messages" onClick={close}><ArrowLeft size={18} className="rtl:rotate-180" /></Button>
      <div className="whatscat-thread-avatar shrink-0">
        {group ? <Initials label={title} /> : <StudentAvatar name={title} avatarUrl={peer?.avatar_url} size="lg" />}
      </div>
      <div className="min-w-0 flex-1">
        <h2 title={title} className="whatscat-thread-title line-clamp-2 font-semibold [overflow-wrap:anywhere] md:line-clamp-none">{title}</h2>
        <p className="whatscat-thread-context text-sm text-text-muted">{peer ? 'Private chat · Roll ' + peer.roll_number : room?.kind ? room.kind + ' group' : 'Visible to everyone in your class'}</p>
      </div>
      <Button variant="secondary" aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={favorite}
        className="whatscat-thread-action min-h-11 !w-11 shrink-0 !px-0" onClick={toggleFavorite}><Star size={18} fill={favorite ? 'currentColor' : 'none'} /></Button>
      <Button variant="secondary" aria-label="Search messages" aria-expanded={messageSearch !== null}
        className="whatscat-thread-action min-h-11 !w-11 shrink-0 !px-0" onClick={() => setMessageSearch(messageSearch === null ? '' : null)}><Search size={18} /></Button>
    </header>
    {room?.kind && <Button variant="ghost" onClick={manage}>Group details</Button>}
    {group && !room?.kind && <div className="whatscat-class-link border-b border-border px-3 py-1">
      <Button variant="ghost" icon={<BookOpen size={16} aria-hidden="true" />} onClick={() => setClassOpen(true)}>
        <span className="md:hidden">Class space</span><span className="hidden md:inline">Class posts and assignments</span>
      </Button>
      {classOpen && <Modal isOpen title={title} maxWidth="2xl" onClose={() => setClassOpen(false)}>
        <Suspense fallback={<p role="status">Loading class posts…</p>}>
          <ClassroomBoard classId={conversation.split('/').pop()} />
        </Suspense>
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
    <ChatTranscript messages={messages} group={group} title={title} conversation={conversation}
      query={messageSearch ?? ''} error={Boolean(error)} followLatest={followLatest}
      onDownload={download} onEdit={group ? undefined : editAttachment} />
    {!canPost ? <p className="p-3 text-center text-sm text-text-muted">Only admins can send messages. Administrators can review messages.</p> : <form onSubmit={send} className="whatscat-composer border-t border-border bg-surface p-2 sm:px-4 sm:py-3">
      {actionError && <p role="alert" className="mb-2 text-sm text-danger">{actionError}</p>}
      <div className="flex items-end gap-2">
        <input ref={attachmentInput} hidden multiple type="file" onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void addFiles(files);
        }} />
        <Button type="button" variant="secondary" className="min-h-11 !w-11 shrink-0 !px-0" aria-label={`Attach notes or a file up to ${chatAttachmentMaxMb} MB`}
          title={`Attach notes or a file up to ${chatAttachmentMaxMb} MB. On a computer you can also drop files here.`} disabled={sending} onClick={() => attachmentInput.current?.click()}><Paperclip size={18} /></Button>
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
      {upload && <div className="flex items-center gap-2 text-sm"><span role="status" title={upload} className="min-w-0 flex-1 truncate">{upload}</span>
        <Button type="button" variant="ghost" onClick={() => uploadController.current?.abort()}>Cancel</Button></div>}
      {!!retryFiles.length && <Button type="button" variant="secondary" disabled={sending} onClick={() => void attach(retryFiles)}>Retry failed uploads</Button>}
      {sending && !upload && <p role="status" className="mt-2 text-sm text-text-muted">Sending…</p>}
      <p className="whatscat-composer-note mt-2 text-xs text-text-muted">Administrators can review messages.</p>
    </form>}
    {editor && <Suspense fallback={<p role="status" className="p-3 text-sm">Loading editor…</p>}>{editor.fields[0]?.word ? <WordEditor fields={editor.fields} filename={editor.message.filename || 'Document'}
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
    </Modal>}</Suspense>}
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

  const previews = useMemo(() => {
    const index = new Map<string, InboxItem>();
    for (const message of inbox) if (!index.has(message.peer_id)) index.set(message.peer_id, message);
    return index;
  }, [inbox]);
  const term = useDebouncedValue(query.trim().toLocaleLowerCase());
  const conversations = useMemo(() => {
    const recent = [...previews.keys()];
    const students = filter === 'Groups' ? [] : (directory?.students ?? []).filter(student =>
      (student.roll_number + ' ' + name(student)).toLocaleLowerCase().includes(term) &&
      (filter !== 'Favorites' || favorites.includes('peer:' + student.id)))
      .sort((a, b) => Number(previews.has(b.id)) - Number(previews.has(a.id)) ||
        (previews.has(a.id) && previews.has(b.id) ? recent.indexOf(a.id) - recent.indexOf(b.id) : 0));
    const rooms: Room[] = [...custom, ...(groups ?? [])];
    return [
      ...rooms.filter(item => item.name.toLocaleLowerCase().includes(term) &&
        (filter !== 'Favorites' || favorites.includes('group:' + item.id)))
        .map(room => ({ key: 'group:' + room.id, room })),
      ...students.map(student => ({ key: 'peer:' + student.id, student })),
    ];
  }, [custom, directory, favorites, filter, groups, previews, term]);
  const directoryPanel = useRef<HTMLDivElement>(null);
  const windowDirectory = conversations.length > 24;
  const directoryRows = useVirtualizer({
    count: conversations.length,
    getScrollElement: () => directoryPanel.current,
    getItemKey: index => conversations[index].key,
    estimateSize: () => 56,
    overscan: 6,
    enabled: windowDirectory,
  });
  const visibleRows = directoryRows.getVirtualItems();
  useEffect(() => { directoryPanel.current?.scrollTo({ top: 0 }); }, [filter, term]);
  return <section className="whatscat-workspace w-full">
    <div className={`whatscat-shell grid min-w-0 overflow-hidden rounded-xl border border-border bg-surface md:grid-cols-[18rem_minmax(0,1fr)] lg:grid-cols-[clamp(17rem,22%,20rem)_minmax(0,1fr)] ${peer || group ? 'whatscat-open' : ''}`}>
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
        <div ref={directoryPanel} tabIndex={0} className="max-h-[64dvh] min-h-0 flex-1 overflow-y-auto p-2 [overflow-anchor:none] md:max-h-none">
          {groupError && <p role="alert" className="p-2 text-sm">{groupError} <button className="underline" onClick={() => retryGroups(n => n + 1)}>Retry</button></p>}
          {error && filter !== 'Groups' && <div role="alert" className="space-y-2 p-2 text-sm"><p>{error}</p><Button onClick={() => setAttempt(value => value + 1)}>Retry</Button></div>}
          {windowDirectory && <div aria-hidden="true" style={{ height: visibleRows[0]?.start ?? 0 }} />}
          {(windowDirectory ? visibleRows.map(row => row.index) : conversations.map((_, index) => index)).map(index => {
            const entry = conversations[index];
            const measure = windowDirectory ? directoryRows.measureElement : undefined;
            if ('room' in entry) {
              const item = entry.room;
              return <button type="button" key={entry.key} data-index={index} ref={measure} aria-pressed={group?.id === item.id}
              className={`flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-muted ${group?.id === item.id ? 'bg-primary/10' : ''}`}
              onClick={() => { setPeer(undefined); setGroup(item); }}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Users size={18} /></span>
              <span className="min-w-0 flex-1"><strong title={item.name} className="block truncate text-sm font-medium">{item.name}</strong><span className="block text-xs text-text-muted">{item.kind ? item.kind + ' group' : 'Class group'}</span></span>
              {favorites.includes('group:' + item.id) && <Star aria-label="Favorite" size={14} className="shrink-0 text-primary" />}
            </button>;
            }
            const student = entry.student;
            const preview = previews.get(student.id);
            const previewText = preview?.filename ? 'File · ' + preview.filename
              : preview?.body || `Roll ${student.roll_number}${student.can_chat ? '' : ' · Chat unavailable'}`;
            return <button type="button" key={entry.key} data-index={index} ref={measure} disabled={!student.can_chat} aria-pressed={peer?.id === student.id}
              onClick={() => { setGroup(undefined); setPeer(student); }}
              className={`flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-muted disabled:opacity-65 ${peer?.id === student.id ? 'bg-primary/10' : ''}`}>
              <StudentAvatar name={name(student)} avatarUrl={student.avatar_url} size="lg" />
              <span className="min-w-0 flex-1"><strong title={name(student)} className="block truncate text-sm font-medium">{name(student)}</strong>
                <span title={previewText} className="block truncate text-xs text-text-muted">{previewText}</span></span>
              {favorites.includes('peer:' + student.id) && <Star aria-label="Favorite" size={14} className="shrink-0 text-primary" />}
              {preview && <time dateTime={preview.created_at} className="shrink-0 text-xs text-text-muted">{new Date(preview.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</time>}
            </button>;
          })}
          {windowDirectory && <div aria-hidden="true" style={{ height: directoryRows.getTotalSize() - (visibleRows.at(-1)?.end ?? 0) }} />}
          {!conversations.length && !groupError && !error &&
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
