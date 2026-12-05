import {FormatBar, appearance, type Formats} from './FormatBar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet, X } from 'lucide-react';
import type { OfficeField } from './ChatAttachment';
import './spreadsheet.css';

function columnName(number: number): string {
  let name = '';
  while (number > 0) {
    number--;
    name = String.fromCharCode(65 + number % 26) + name;
    number = Math.floor(number / 26);
  }
  return name;
}

function columnNumber(name: string) {
  return [...name].reduce((total, character) => total * 26 + character.charCodeAt(0) - 64, 0);
}

type Props = {
  fields: OfficeField[];
  filename: string;
  error: string;
  busy: boolean;
  onSave: (changes: Record<string, string>, formats: Formats) => void;
  onClose: () => void;
};

export default function SpreadsheetEditor({ fields, filename, busy, error, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState(0);
  const [active, setActive] = useState('A1');
  const [changes, update] = useState<Record<string, string>>({});
  const [warning, warn] = useState('');
  const [offset, scroll] = useState({ row: 0, col: 0 });
  const sheets = useMemo(() => [...new Set(fields.map(field => field.excel!.sheet))], [fields]);
  const cells = useMemo(() => {
    const result = new Map<string, { key: string; value: string; editable: boolean }>();
    fields.forEach((field, index) => {
      const cell = field.excel!;
      if (cell.sheet === sheets[sheet]) result.set(cell.column + cell.row, {
        key: String(index), value: field.value, editable: cell.editable,
      });
    });
    return result;
  }, [fields, sheet, sheets]);
  function lookup(address: string) {
    return cells.get(address) ?? { key: sheet + '!' + address, value: '', editable: true };
  }
  function valueAt(address: string) {
    const cell = lookup(address);
    return changes[cell.key] ?? cell.value;
  }
  function change(address: string, value: string) {
    const cell = lookup(address);
    if (!cell.editable || busy) return;
    warn('');
    update(previous => {
      const next = { ...previous };
      if (value === cell.value) delete next[cell.key];
      else next[cell.key] = value;
      return next;
    });
  }
  const [formats, setFormats] = useState<Formats>({});
  const count = Object.keys({...changes,...formats}).length;
  function close() {
    if (!busy && (!count || confirm('Discard unsent spreadsheet changes?'))) onClose();
  }
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function move(row: number, col: number) {
    if (row < 1 || row > 1048576 || col < 1 || col > 16384) return;
    const address = columnName(col) + row;
    setActive(address);
    const panel = grid.current!;
    const y = (row - 1) * 32;
    const x = (col - 1) * 132;
    if (y < panel.scrollTop || y + 64 > panel.scrollTop + panel.clientHeight) panel.scrollTop = y;
    if (x < panel.scrollLeft || x + 188 > panel.scrollLeft + panel.clientWidth) panel.scrollLeft = x;
    scroll({ row: Math.floor(panel.scrollTop / 32), col: Math.floor(panel.scrollLeft / 132) });
    requestAnimationFrame(() => grid.current?.querySelector<HTMLInputElement>('[data-cell="' + address + '"]')?.select());
  }
  const rows = Array.from({ length: 60 }, (_, i) => offset.row + i + 1).filter(n => n <= 1048576);
  const columns = Array.from({ length: 26 }, (_, i) => offset.col + i + 1).filter(n => n <= 16384);
  const selected = lookup(active);
  return <dialog ref={dialog} className="sheet-editor" aria-label="Edit Excel workbook" onCancel={event => { event.preventDefault(); close(); }}>
    <div className="sheet-layout">
      <header><Sheet size={22} /><b>CatSheets</b><strong>{filename}</strong>
        <button className="sheet-save" disabled={busy || !count || count > 500} onClick={() => onSave(changes, formats)}>{busy ? 'Sending…' : 'Send edited copy'}</button>
        <button aria-label="Close editor" onClick={close}><X size={20} /></button>
      </header>
      <FormatBar target={selected.key} base={fields[Number(selected.key)]?.format} formats={formats} set={setFormats} disabled={busy || !selected.editable} />
      <div className="sheet-formula">
        <form onSubmit={event => {
          event.preventDefault();
          const match = String(new FormData(event.currentTarget).get('address')).trim().toUpperCase().match(/^([A-Z]{1,3})([1-9]\d{0,6})$/);
          if (!match || columnNumber(match[1]) > 16384 || Number(match[2]) > 1048576) return warn('Enter a valid cell address.');
          warn('');
          move(Number(match[2]), columnNumber(match[1]));
        }}>
          <input key={sheet + active} aria-label="Go to cell" name="address" defaultValue={active} />
        </form>
        <i>fx</i>
        <input aria-label="Cell value" value={valueAt(active)} maxLength={10000} readOnly={!selected.editable || busy}
          onChange={event => change(active, event.target.value)} />
      </div>
      {(warning || error || count > 500) && <p role="alert">{warning || error || 'Save up to 500 changes at once.'}</p>}
      <div className="sheet-grid" ref={grid} onScroll={event => {
        const panel = event.currentTarget;
        const row = Math.floor(panel.scrollTop / 32), col = Math.floor(panel.scrollLeft / 132);
        if (row !== offset.row || col !== offset.col) scroll({ row, col });
      }}>
        <div className="sheet-canvas">
          <div className="sheet-columns">{columns.map(col => <b key={col} style={{ left: 56 + (col - 1) * 132 }}>{columnName(col)}</b>)}</div>
          <div className="sheet-rows">{rows.map(row => <b key={row} style={{ top: row * 32 }}>{row}</b>)}</div>
          {rows.map(row => columns.map(col => {
            const address = columnName(col) + row;
            const cell = lookup(address);
            return <input key={sheet + address} data-cell={address} aria-label={address} maxLength={10000}
              style={{ ...appearance({...fields[Number(cell.key)]?.format,...formats[cell.key]}), top: row * 32, left: 56 + (col - 1) * 132 }}
              className={address === active ? 'selected' : changes[cell.key] !== undefined ? 'changed' : ''}
              value={valueAt(address)} readOnly={!cell.editable || busy}
              onFocus={event => { setActive(address); event.currentTarget.select(); }}
              onChange={event => change(address, event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                const step = event.shiftKey ? -1 : 1;
                const directions: Record<string, number[]> = { Enter: [step, 0], Tab: [0, step], ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
                const direction = directions[event.key];
                if (direction && !event.altKey && !event.ctrlKey && !event.metaKey) {
                  event.preventDefault();
                  move(row + direction[0], col + direction[1]);
                }
              }} />;
          }))}
        </div>
      </div>
      <footer>{sheets.map((name, index) => <button key={name} aria-pressed={sheet === index} onClick={() => {
        setSheet(index); setActive('A1'); grid.current?.scrollTo(0, 0); scroll({ row: 0, col: 0 });
      }}>{name}</button>)}</footer>
      <small>{count} changed · {selected.editable ? 'Values only · Formulas are read-only' : 'Read-only cell'} · First 500 populated cells loaded</small>
    </div>
  </dialog>;
}
