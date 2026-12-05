import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { formatApiErrorMessage } from '../utils/apiError';
import { Bell } from 'lucide-react';
import { localDate } from '../utils/formatDate';
import { apiClient } from '../services/api';

type EventNotice = {id:string;title:string;start_date:string;status:string;updated_at:string;location:string};

type Notice = { id: string; peer_id: string; sender: string; body: string; filename?: string };

export function StudentNotifications({ openChat }: { openChat?: (peer: string) => void }) {
  const [events,setEvents]=useState<EventNotice[]>([]);
  const [eventError,setEventError]=useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [seen, setSeen] = useState<string>();
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      let delay = 10000;
      try {
        const { data } = await apiClient.get<Notice[]>('/student-portal/classmates/inbox', { signal: controller.signal });
        if (!controller.signal.aborted) { setNotices(data); setError(''); }
      } catch (cause) {
        if (controller.signal.aborted) return;
        const status = axios.isAxiosError(cause) ? cause.response?.status : undefined;
        if (status && [403, 404, 409].includes(status)) {
          setNotices([]);
          setError(formatApiErrorMessage(cause, 'Ask your administrator to check your student record.'));
          delay = 60000;
        } else {
          setError('Chat notifications are temporarily unavailable.');
        }
      }
      if (!controller.signal.aborted) { setLoading(false); timer = window.setTimeout(refresh, delay); }
    }
    void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refreshEvents() {
      try {
        const {data} = await apiClient.get<EventNotice[]>('/academic-events', {
          params: {start: localDate(new Date())}, signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setEvents(data.sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,5));
          setEventError(false);
        }
      } catch {
        if (!controller.signal.aborted) setEventError(true);
      }
      if (!controller.signal.aborted) timer=window.setTimeout(refreshEvents,60000);
    }
    void refreshEvents();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  }, []);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const details = panel.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    }
    function escape(event: KeyboardEvent) {
      const details = panel.current;
      if (event.key === 'Escape' && details?.open) {
        details.open = false;
        details.querySelector('summary')?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  const latest = [notices[0]?.id,events[0]?.updated_at].filter(Boolean).join('|');
  const hasNew = Boolean(latest && seen !== latest);
  return <details ref={panel} className="relative" onToggle={event => {
    if (event.currentTarget.open) setSeen(latest);
  }}>
    <summary aria-label={hasNew ? 'Notifications, new updates' : 'Notifications'} title="Notifications"
      className="relative grid h-11 w-11 cursor-pointer list-none place-items-center rounded-lg hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
      <Bell size={17} aria-hidden="true" />
      {hasNew && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary" />}
    </summary>
    <div className="fixed end-[max(.5rem,var(--safe-end))] top-[calc(4rem+var(--safe-top))] mt-1 max-h-96 w-[min(20rem,calc(100vw-1rem))] sm:absolute sm:end-0 sm:top-full overflow-auto rounded-xl border border-border sams-glass-panel p-3 text-text shadow-lg">
      <h2 className="text-sm font-semibold">Academic updates</h2>
      {events.map(event=><p key={event.id} className="my-2 text-sm"><strong>{event.title}</strong><br/>{event.start_date} · {event.status === 'CANCELLED' ? 'Cancelled' : 'Published'}{event.location && ' · '+event.location}</p>)}
      {eventError ? <p className="text-sm text-text-muted">Event updates unavailable.</p> : !events.length && <p className="text-sm text-text-muted">No upcoming event updates.</p>}
      <h2 className="mt-3 border-t border-border pt-2 text-sm font-semibold">Recent chat messages</h2>
      {loading && <p role="status" className="mt-2 text-sm text-text-muted">Loading messages…</p>}
      {!loading && !error && !notices.length && <p className="mt-2 text-sm text-text-muted">No recent messages.</p>}
      {error && <p className="mt-2 text-sm text-text-muted">{error}</p>}
      {notices.map(notice => <button key={notice.id} className="mt-1 block min-h-11 w-full rounded-lg px-2 py-1 text-left text-sm hover:bg-surface-muted"
        onClick={() => {
          setSeen(latest);
          if (panel.current) panel.current.open = false;
          openChat?.(notice.peer_id);
        }}>
        <strong className="block truncate" title={notice.sender}>{notice.sender}</strong>
        <span className="block truncate text-text-muted" title={notice.filename ? 'File · ' + notice.filename : notice.body}>{notice.filename ? 'File · ' + notice.filename : notice.body}</span>
      </button>)}
    </div>
  </details>;
}
