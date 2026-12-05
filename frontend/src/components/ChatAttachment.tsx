import {appearance, type Format} from './FormatBar';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Download, FileText, ImageIcon, Pencil, X, ZoomIn, ZoomOut } from 'lucide-react';
import { apiClient } from '../services/api';
import { formatApiErrorMessage } from '../utils/apiError';
import { Button } from './ui';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

type WordRun = { text: string; bold?: boolean; italic?: boolean; underline?: boolean };
export type OfficeField = {
  format?: Format;
  label: string;
  value: string;
  word?: { heading: number | null; editable: boolean; runs: WordRun[] };
  excel?: { sheet: string; row: number; column: string; editable: boolean };
};

function FileViewer({ filename, details, onClose, onDownload, onEdit, children }: {
  filename: string;
  details: string;
  onClose: () => void;
  onDownload: () => void;
  onEdit?: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} aria-label={filename} className="file-viewer"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="file-viewer-shell">
      <header className="file-viewer-toolbar">
        <span className="file-viewer-symbol" aria-hidden="true"><FileText size={22} /></span>
        <div className="file-viewer-title">
          <h2 title={filename}>{filename}</h2>
          <p title={details}>{details}</p>
        </div>
        {onEdit && <button type="button" className="file-viewer-edit" aria-label="Edit a copy" title="Edit a copy" onClick={onEdit}>
          <Pencil size={18} /><span>Edit a copy</span>
        </button>}
        <button type="button" aria-label="Download file" title="Download file" onClick={onDownload}><Download size={20} /></button>
        <button type="button" autoFocus aria-label="Close dialog" title="Close preview" onClick={onClose}><X size={22} /></button>
      </header>
      {children}
    </div>
  </dialog>;
}

function WordPreview({ fields }: { fields: OfficeField[] }) {
  return <div className="file-word-page">
    {fields.map((field, index) => {
      const level = field.word?.heading;
      const Paragraph = level ? (`h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6') : 'p';
      return <Paragraph style={appearance(field.format)} key={index} className={`min-h-5 whitespace-pre-wrap break-words ${level ? 'mb-2 mt-4 font-semibold' : 'mb-2 text-sm leading-relaxed'} ${level === 1 ? 'text-2xl' : level ? 'text-lg' : ''}`}>
        {field.word ? field.word.runs.map((run, runIndex) => <span key={runIndex}
          className={`${run.bold ? 'font-bold' : ''} ${run.italic ? 'italic' : ''} ${run.underline ? 'underline' : ''}`}>{run.text}</span>) : field.value}
      </Paragraph>;
    })}
  </div>;
}
function ExcelPreview({ fields }: { fields: OfficeField[] }) {
  const sheets = [...new Set(fields.flatMap(field => field.excel ? [field.excel.sheet] : []))];
  const [sheet, setSheet] = useState(sheets[0]);
  const [columnPage, setColumnPage] = useState(0);
  const cells = fields.flatMap(field =>
    field.excel?.sheet === sheet ? [{ ...field.excel, format: field.format, value: field.value }] : [],
  );
  const columns = [...new Set(cells.map(cell => cell.column))].sort(
    (a, b) => a.length - b.length || a.localeCompare(b),
  );
  const pageSize = 12;
  const activeColumns = columns.slice(columnPage * pageSize, (columnPage + 1) * pageSize);
  const visibleColumns = new Set(activeColumns);
  const rows = new Map<number, Map<string, typeof cells[number]>>();
  for (const cell of cells) {
    if (!visibleColumns.has(cell.column)) continue;
    const row = rows.get(cell.row) ?? new Map<string, typeof cells[number]>();
    row.set(cell.column, cell);
    rows.set(cell.row, row);
  }
  return <section className="file-excel-page" aria-label="Excel workbook preview">
    <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
      <label className="flex min-w-0 items-center gap-2 text-sm font-medium">Worksheet
        <select className="min-w-0 rounded border border-border bg-surface p-2" value={sheet}
          onChange={event => { setSheet(event.target.value); setColumnPage(0); }}>
          {sheets.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      {columns.length > pageSize && <div className="ml-auto flex gap-2">
        <Button variant="secondary" disabled={columnPage === 0} onClick={() => setColumnPage(columnPage - 1)}>Previous columns</Button>
        <Button variant="secondary" disabled={(columnPage + 1) * pageSize >= columns.length} onClick={() => setColumnPage(columnPage + 1)}>Next columns</Button>
      </div>}
    </div>
    <div className="overflow-x-auto">
      <table>
        <thead><tr><th aria-label="Row number" />{activeColumns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {[...rows].map(([number, row]) => <tr key={number}>
            <th scope="row">{number}</th>
            {activeColumns.map(column => <td key={column} style={appearance(row.get(column)?.format)}>{row.get(column)?.value ?? ''}</td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}

const imageTypes = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'],
  ['webp', 'image/webp'], ['gif', 'image/gif'], ['avif', 'image/avif'],
]);
const officeTypes = new Map([['txt', 'Text'], ['md', 'Markdown'], ['docx', 'Word'], ['xlsx', 'Excel'], ['pptx', 'PowerPoint']]);

function PdfPreview({ file }: { file: Blob }) {
  const [document, setDocument] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [readyPage, setReadyPage] = useState(0);
  const [zoom, setZoom] = useState(100);
  const scroller = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let disposed = false;
    let dispose: (() => void) | undefined;
    async function open() {
      const [pdfjs, bytes] = await Promise.all([import('pdfjs-dist'), file.arrayBuffer()]);
      if (disposed) return;
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;
      const task = pdfjs.getDocument({ data: bytes });
      dispose = () => { void task.destroy().catch(() => {}); };
      const document = await task.promise;
      if (!disposed) setDocument(document);
    }
    void open().catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; dispose?.(); };
  }, [file]);

  useEffect(() => {
    if (!document || !canvas.current) return;
    const target = canvas.current;
    let disposed = false;
    let render: RenderTask | undefined;
    async function draw(pdf: PDFDocumentProxy) {
      const sheet = await pdf.getPage(page);
      if (disposed) return;
      const natural = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: Math.min(1800 / natural.width, 2300 / natural.height) });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      render = sheet.render({ canvas: target, viewport });
      await render.promise;
      if (!disposed) setReadyPage(page);
    }
    void draw(document).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; render?.cancel(); };
  }, [document, page]);

  function goToPage(next: number) {
    if (!document || !Number.isInteger(next) || next < 1 || next > document.numPages || next === page) return;
    setReadyPage(0);
    setPage(next);
    scroller.current?.scrollTo({ top: 0, left: 0 });
  }

  if (failed) return <div className="file-stage"><p role="alert">This PDF could not be previewed. You can still download it.</p></div>;
  return <div className="file-pdf">
    <div className="file-stage" ref={scroller}>
      {readyPage !== page && <p role="status">Loading PDF page…</p>}
      <canvas ref={canvas} hidden={readyPage !== page} role="img" aria-label={`PDF page ${page}`}
        className="file-pdf-page" style={{ width: zoom + '%', maxWidth: Math.round(1200 * zoom / 100) }} />
    </div>
    {document && <nav className="file-pdf-controls" aria-label="PDF page and zoom controls">
      <form onSubmit={event => {
        event.preventDefault();
        const input = event.currentTarget.elements.namedItem('page') as HTMLInputElement;
        goToPage(input.valueAsNumber);
        input.value = String(Math.min(document.numPages, Math.max(1, input.valueAsNumber || page)));
      }}>
        <input key={page} name="page" type="number" min={1} max={document.numPages} defaultValue={page} aria-label="Page number"
          onBlur={event => { if (event.currentTarget.valueAsNumber !== page) event.currentTarget.value = String(page); }} />
        <span className="sr-only" role="status">Page {page} of {document.numPages}</span>
        <span aria-hidden="true">/ {document.numPages}</span>
      </form>
      <button type="button" aria-label="Previous page" title="Previous page" disabled={page === 1} onClick={() => goToPage(page - 1)}><ChevronUp size={19} /></button>
      <button type="button" aria-label="Next page" title="Next page" disabled={page >= document.numPages} onClick={() => goToPage(page + 1)}><ChevronDown size={19} /></button>
      <button type="button" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}><ZoomOut size={19} /></button>
      <button type="button" title="Reset zoom" aria-label={`Reset zoom, currently ${zoom}%`} onClick={() => {
        setZoom(100);
        scroller.current?.scrollTo({ left: 0 });
      }}>{zoom}%</button>
      <button type="button" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 200} onClick={() => setZoom(zoom + 25)}><ZoomIn size={19} /></button>
    </nav>}
  </div>;
}

export default function ChatAttachment({ filename, path, details, onDownload, onEdit, onPreviewChange }: {
  filename: string;
  path: string;
  details: string;
  onDownload: () => void;
  onEdit?: (fields: OfficeField[]) => void;
  onPreviewChange?: (opened: boolean) => void;
}) {
  const extension = filename.split('.').pop()?.toLowerCase() ?? '';
  const imageType = imageTypes.get(extension);
  const officeType = officeTypes.get(extension);
  const pdf = extension === 'pdf';
  const word = extension === 'docx';
  const card = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [opened, setOpened] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [preview, setPreview] = useState<Blob | OfficeField[]>();
  const [imageFailed, setImageFailed] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!imageType || !card.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '160px' });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [imageType]);

  const loadImage = visible || opened;
  useEffect(() => {
    if (!imageType || !loadImage) return;
    const controller = new AbortController();
    let url = '';
    setImageFailed(false);
    apiClient.get<Blob>(path, { responseType: 'blob', signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(new Blob([data], { type: imageType }));
        setImageUrl(url);
      })
      .catch(() => { if (!controller.signal.aborted) setImageFailed(true); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [imageType, loadImage, path]);

  useEffect(() => {
    if (!opened || (!pdf && !officeType)) return;
    const controller = new AbortController();
    const request = officeType ? apiClient.get<OfficeField[]>(path + '/office', { signal: controller.signal })
      : apiClient.get<Blob>(path, { responseType: 'blob', signal: controller.signal });
    request.then(({ data }) => {
      if (!controller.signal.aborted) setPreview(data);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(formatApiErrorMessage(reason, 'This file could not be previewed. You can still download it.'));
    });
    return () => controller.abort();
  }, [officeType, opened, path, pdf]);

  function open() {
    setOpened(true);
    onPreviewChange?.(true);
  }

  function close() {
    setOpened(false);
    onPreviewChange?.(false);
    setPreview(undefined);
    setError('');
  }

  return <div ref={card} className="chat-attachment">
    {imageType && <button type="button" className="chat-thumbnail" onClick={open} aria-label={`Preview ${filename}`}>
      {imageUrl && !imageFailed
        ? <img src={imageUrl} alt="" onError={() => setImageFailed(true)} />
        : <ImageIcon size={24} aria-hidden="true" />}
    </button>}
    <div className="chat-file-row">
      {(officeType || pdf) ? <button type="button" className="chat-file-open"
        aria-label={`Preview ${filename}`} onClick={open}>
        <span aria-hidden="true" className={`chat-file-icon ${pdf ? 'chat-file-icon-pdf' : ''}`}><FileText size={19} /></span>
        <span className="min-w-0">
          <span title={filename} className="line-clamp-2 [overflow-wrap:anywhere] font-medium">{filename}</span>
          <span className="block text-xs text-text-muted">{officeType || 'PDF'}</span>
        </span>
      </button> : <div className="chat-file-open">
        <span className="chat-file-icon" aria-hidden="true"><FileText size={19} /></span>
        <span title={filename} className="min-w-0 line-clamp-2 [overflow-wrap:anywhere] font-medium">{filename}</span>
      </div>}
      <Button variant="ghost" className="!w-11 shrink-0 !px-0" aria-label={`Download ${filename}`} onClick={onDownload}><Download size={18} /></Button>
    </div>
    {opened && <FileViewer filename={filename} details={details} onClose={close} onDownload={onDownload}
      onEdit={Array.isArray(preview) && onEdit && preview.some(field => field.excel?.editable !== false && field.word?.editable !== false) ? () => { onEdit(preview); close(); } : undefined}>
      {preview instanceof Blob ? <PdfPreview file={preview} /> : <div className="file-stage">
        {imageType && (imageFailed ? <p role="alert">This image could not be previewed.</p> :
          imageUrl ? <img src={imageUrl} alt={filename} className="file-image-page" />
            : <p role="status">Loading image…</p>)}
        {error && <p role="alert">{error}</p>}
        {!imageType && !preview && !error && <p role="status">Loading file preview…</p>}
        {Array.isArray(preview) && (word ? <>
          <p className="file-viewer-note">Text preview · Download to see the full page layout</p>
          <WordPreview fields={preview} />
        </> : extension === 'txt' || extension === 'md' ? <pre className="file-word-page whitespace-pre-wrap break-words">{preview[0]?.value}</pre> : extension === 'xlsx'  && preview.some(field => field.excel) ? <>
          <p className="file-viewer-note">Up to 500 cells · Formulas and other unsupported cell types are read-only</p>
          <ExcelPreview fields={preview} />
        </> : <div className="file-word-page">
          <p className="mb-3 text-sm text-text-muted">Text and cell values. Download the file to view its original layout.</p>
          <dl className="divide-y divide-border">
            {preview.map((field, index) => <div key={index} className="py-2">
              <dt className="text-xs font-medium text-text-muted">{field.label}</dt>
              <dd className="whitespace-pre-wrap break-words">{field.value || '—'}</dd>
            </div>)}
          </dl>
        </div>)}
      </div>}
    </FileViewer>}
  </div>;
}
