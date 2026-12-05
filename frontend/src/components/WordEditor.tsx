import {FormatBar, appearance, type Formats} from './FormatBar';
import { useLayoutEffect, useRef, useState } from 'react';
import { FileText, Minus, Plus, X } from 'lucide-react';
import type { OfficeField } from './ChatAttachment';
import './word-editor.css';

type Props = {
  filename: string;
  fields: OfficeField[];
  busy: boolean;
  error: string;
  onSave: (changes: Record<string, string>, formats: Formats) => void;
  onClose: () => void;
};

function fit(input: HTMLTextAreaElement) {
  input.style.height = 'auto';
  input.style.height = input.scrollHeight + 'px';
}

export default function WordEditor({ filename, fields, busy, error, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [active,setActive] = useState(fields.findIndex(f=>f.word?.editable));
  const [zoom, setZoom] = useState(100);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [formats, setFormats] = useState<Formats>({});
  const count = Object.keys({...changes,...formats}).length;
  const words = fields.reduce((sum, field, index) =>
    sum + ((changes[index] ?? field.value).match(/\S+/g)?.length ?? 0), 0);

  function close() {
    if (!busy && (!count || confirm('Discard your unsent changes?'))) onClose();
  }

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    paper.current?.querySelector('textarea')?.focus();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    const element = paper.current!;
    const resize = () => element.querySelectorAll('textarea').forEach(fit);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [zoom, formats]);

  return <dialog className="word-editor" aria-label="Edit Word file" ref={dialog}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="word-workspace">
      <header>
        <FileText aria-hidden="true" size={21} /><b>CatDocs</b>
        <strong className="min-w-0 flex-1 truncate" title={filename}>{filename}</strong>
        <button className="word-send" disabled={busy || !count} onClick={() => onSave(changes, formats)}>
          {busy ? 'Sending…' : 'Send edited copy'}
        </button>
        <button aria-label="Close editor" disabled={busy} onClick={close}><X size={20} /></button>
      </header>
      <FormatBar target={String(active)} base={fields[Number(String(active))]?.format} formats={formats} set={setFormats} disabled={busy || active < 0} />
      <div className="word-tools">
        <span className="flex-1">{words} {words === 1 ? 'word' : 'words'}{count > 0 && ' · Unsaved'}</span>
        <button aria-label="Zoom out" disabled={zoom <= 80} onClick={() => setZoom(zoom - 10)}><Minus size={16} /></button>
        <button aria-label="Reset zoom" onClick={() => setZoom(100)}>{zoom}%</button>
        <button aria-label="Zoom in" disabled={zoom >= 180} onClick={() => setZoom(zoom + 10)}><Plus size={16} /></button>
      </div>
      {error && <p role="alert" className="bg-red-50 p-3 text-red-800">{error}</p>}
      <div className="word-scroll">
        <div className="word-paper" ref={paper} style={{ fontSize: 16 * zoom / 100 }}>
          {fields.map((field, index) => {
            const heading = field.word?.heading;
            const runs = field.word?.runs.filter(run => run.text) ?? [];
            return <div key={index} className="word-block" style={{
              fontSize: heading ? (heading === 1 ? '1.8em' : '1.35em') : '1em',
              fontWeight: heading || (runs.length && runs.every(run => run.bold)) ? 700 : 400,
              fontStyle: runs.length && runs.every(run => run.italic) ? 'italic' : 'normal',
            }}>
              {field.word?.editable === false ? <div className="whitespace-pre-wrap break-words">
                <small className="block text-xs text-slate-500">Read-only</small>{field.value}
              </div> : <textarea style={appearance({...field.format,...formats[index]},zoom)} onFocus={()=>setActive(index)} aria-label={field.label} rows={1} maxLength={10000} readOnly={busy}
                placeholder={index === 0 && !field.value ? 'Start typing…' : undefined}
                defaultValue={field.value} onChange={event => {
                  const input = event.currentTarget;
                  fit(input);
                  const value = input.value;
                  setChanges(previous => {
                    const next = { ...previous };
                    if (value === field.value) delete next[index];
                    else next[index] = value;
                    return next;
                  });
                }} onKeyDown={event => {
                  const input = event.currentTarget;
                  if (event.nativeEvent.isComposing || input.selectionStart !== input.selectionEnd) return;
                  const back = event.key === 'ArrowUp' && input.selectionStart === 0;
                  const forward = event.key === 'ArrowDown' && input.selectionEnd === input.value.length;
                  if (!back && !forward) return;
                  const inputs = Array.from(paper.current!.querySelectorAll('textarea'));
                  const target = inputs[inputs.indexOf(input) + (back ? -1 : 1)];
                  if (!target) return;
                  event.preventDefault();
                  target.focus();
                  const position = back ? target.value.length : 0;
                  target.setSelectionRange(position, position);
                }} />}
            </div>;
          })}
        </div>
      </div>
    </div>
  </dialog>;
}
