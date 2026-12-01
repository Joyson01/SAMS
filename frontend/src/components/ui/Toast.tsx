import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { IconButton } from './IconButton';

type Variant = 'success' | 'error' | 'info';
type ToastMessage = { id: number; message: string; variant: Variant };
const ToastContext = createContext<(message: string, variant?: Variant) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<ToastMessage[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const sequence = useRef(0);
  useEffect(() => {
    const activeTimers = timers.current;
    return () => activeTimers.forEach(clearTimeout);
  }, []);

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setMessages(items => items.filter(item => item.id !== id));
  }, []);

  const toast = useCallback((message: string, variant: Variant = 'success') => {
    const id = ++sequence.current;
    setMessages(items => [...items, { id, message, variant }]);
    timers.current.set(id, setTimeout(() => dismiss(id), 6000));
  }, [dismiss]);

  return <ToastContext.Provider value={toast}>
    {children}
    <div aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex max-h-[70dvh] w-96 max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-y-auto">
      {messages.map(item => {
        const Icon = { error: AlertCircle, success: CheckCircle2, info: Info }[item.variant];
        const tone = { error: 'text-danger', success: 'text-success', info: 'text-info' }[item.variant];
        return <div key={item.id} className="route-enter pointer-events-auto flex items-center gap-3 rounded-lg border border-border bg-surface py-2 pl-4 pr-1 shadow-lg">
          <Icon aria-hidden="true" size={19} className={`shrink-0 ${tone}`}/>
          <span className="min-w-0 flex-1 break-words text-sm"><span className="sr-only">{item.variant}. </span>{item.message}</span>
          <IconButton label="Dismiss notification" onClick={() => dismiss(item.id)}><X size={16}/></IconButton>
        </div>;
      })}
    </div>
  </ToastContext.Provider>;
}
