import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, ChevronDown, ChevronUp, Undo2, Redo2} from 'lucide-react';

export type Format = {bold?:boolean; italic?:boolean; underline?:boolean; align?:'left'|'center'|'right'; family?:string; size?:number; color?:string};
export type Formats = Record<string,Format>;
export function appearance(f:Format={}, zoom=100):CSSProperties {
  return {fontFamily:f.family,fontSize:f.size ? f.size*zoom/100+'pt':undefined,color:f.color,textAlign:f.align,
    fontWeight:f.bold === undefined ? undefined : f.bold ? 700 : 400,
    fontStyle:f.italic?'italic':'normal',textDecoration:f.underline?'underline':'none'};
}

export function FormatBar({target,base,formats,set,disabled}:{target:string;base?:Format;formats:Formats;set:(next:Formats)=>void;disabled:boolean}) {
  const [query,search]=useState('');
  const [expanded, setExpanded] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const undo=useRef<Formats[]>([]);
  const redo=useRef<Formats[]>([]);
  const current={...base,...formats[target]};
  function change(patch:Format) {
    undo.current=[...undo.current.slice(-49),formats];
    redo.current=[];
    set({...formats,[target]:{...formats[target],...patch}});
  }
  function history(back:boolean){
    const previous=(back?undo:redo).current.pop();
    if(previous){(back?redo:undo).current.push(formats);set(previous)}
  }
  const commands=[
    {name:'Undo formatting',icon:Undo2,run:()=>history(true)},
    {name:'Redo formatting',icon:Redo2,run:()=>history(false)},
    ...(['bold','italic','underline'] as const).map((key,i)=>({name:['Bold','Italic','Underline'][i],icon:[Bold,Italic,Underline][i],pressed:!!current[key],run:()=>change({[key]:!current[key]})})),
    ...(['left','center','right'] as const).map((align,i)=>({name:'Align '+align,icon:[AlignLeft,AlignCenter,AlignRight][i],pressed:current.align===align,run:()=>change({align})}))
  ];
  const matches=commands.filter(c=>c.name.toLowerCase().includes(query.toLowerCase()));
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if (e.altKey && e.key === '/') {
        e.preventDefault();
        setExpanded(true);
        setSearchFocused(true);
        input.current?.focus();
        return;
      }
      if(disabled || !(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return;
      const index='biu'.indexOf(e.key.toLowerCase());
      if(index>=0){e.preventDefault();commands[index+2].run()}
    }
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  });
  useEffect(() => {
    if (expanded && searchFocused) input.current?.focus();
  }, [expanded, searchFocused]);

  function renderCommand(command: typeof commands[number], showLabel = false) {
    const Icon = command.icon;
    const shortcuts: Record<string, string> = { Bold: 'B', Italic: 'I', Underline: 'U' };
    const shortcut = shortcuts[command.name];
    const title = shortcut ? `${command.name} (Ctrl/⌘ + ${shortcut})` : command.name;
    return <button key={command.name} type="button" title={title} aria-label={command.name}
      className={showLabel ? 'office-command-result' : undefined}
      disabled={disabled || (command.name === 'Undo formatting' && !undo.current.length)
        || (command.name === 'Redo formatting' && !redo.current.length)}
      aria-pressed={'pressed' in command ? command.pressed : undefined}
      onMouseDown={event => event.preventDefault()}
      onClick={() => { command.run(); search(''); }}>
      {showLabel ? command.name : <Icon size={17} aria-hidden="true" />}
    </button>;
  }

  return <div className="office-toolbar" role="group" aria-label="Text formatting">
    <div className="office-toolbar-row">
      {commands.slice(0, 5).map(command => renderCommand(command))}
      <button ref={moreButton} type="button" className="office-more" aria-expanded={expanded} onClick={() => {
        setExpanded(!expanded);
        setSearchFocused(false);
      }}>
        More formatting {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
    </div>
    {expanded && <div className="office-toolbar-row office-toolbar-extra">
      <label>Font
        <select aria-label="Font family" disabled={disabled} value={current.family || ''} onChange={event => change({family: event.target.value})}>
          <option disabled value="">Default</option>
          {current.family && !['Arial','Calibri','Georgia','Times New Roman','Verdana'].includes(current.family)
            && <option disabled>{current.family}</option>}
          {['Arial','Calibri','Georgia','Times New Roman','Verdana'].map(font => <option key={font}>{font}</option>)}
        </select>
      </label>
      <label>Size
        <select aria-label="Font size" disabled={disabled} value={current.size || ''} onChange={event => change({size: Number(event.target.value)})}>
          <option disabled value="">Default</option>
          {current.size && ![8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72].includes(current.size)
            ? <option disabled>{current.size}</option> : null}
          {[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72].map(size => <option key={size}>{size}</option>)}
        </select>
      </label>
      <label>Color <input type="color" aria-label="Text color" disabled={disabled} value={current.color || getComputedStyle(document.documentElement).getPropertyValue('--document-color-input').trim()}
        onChange={event => change({color: event.target.value})} /></label>
      {commands.slice(5).map(command => renderCommand(command))}
      <input ref={input} type="search" aria-label="Search commands" placeholder="Search commands" value={query}
        onChange={event => search(event.target.value)} onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            search('');
            setExpanded(false);
            setSearchFocused(false);
            moreButton.current?.focus();
          }
          if (event.key === 'Enter' && query.trim() && !disabled) {
            const first = matches[0];
            if (first) { first.run(); search(''); }
          }
        }} />
      {!!query.trim() && (matches.length ? matches.map(command => renderCommand(command, true)) : <span role="status">No matching commands</span>)}
    </div>}
  </div>;
}
