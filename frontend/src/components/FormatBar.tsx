import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, Search, ChevronDown, ChevronUp, Undo2, Redo2} from 'lucide-react';

export type Format = {bold?:boolean; italic?:boolean; underline?:boolean; align?:'left'|'center'|'right'; family?:string; size?:number; color?:string};
export type Formats = Record<string,Format>;
export function appearance(f:Format={}, zoom=100):CSSProperties {
  return {fontFamily:f.family,fontSize:f.size ? f.size*zoom/100+'pt':undefined,color:f.color,textAlign:f.align,
    fontWeight:f.bold === undefined ? undefined : f.bold ? 700 : 400,
    fontStyle:f.italic?'italic':'normal',textDecoration:f.underline?'underline':'none'};
}

export function FormatBar({target,base,formats,set,disabled}:{target:string;base?:Format;formats:Formats;set:(next:Formats)=>void;disabled:boolean}) {
  const [query,search]=useState('');
  const [hidden,collapse]=useState(false);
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
      if(e.altKey && e.key==='/'){e.preventDefault(); input.current?.focus();return}
      if(disabled || !(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return;
      const index='biu'.indexOf(e.key.toLowerCase());
      if(index>=0){e.preventDefault();commands[index+2].run()}
    }
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  });
  return <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-3 py-1 text-sm text-slate-800">
    <Search size={16} className="shrink-0"/>
    <input ref={input} aria-label="Search commands" placeholder="Menus" className="w-24 shrink-0 rounded-full bg-white px-2 py-1" value={query}
      onChange={e=>search(e.target.value)} onKeyDown={e=>{
        if(e.key==='Escape'){e.preventDefault();search('')}
        if(e.key==='Enter'&&!disabled){matches[0]?.run();search('')}
      }}/>
    {(!hidden||query)&&<fieldset disabled={disabled} className="flex shrink-0 items-center gap-1 disabled:opacity-50">
      {!query&&<>
        <select aria-label="Font family" className="max-w-32 bg-transparent p-1" value={current.family||''} onChange={e=>change({family:e.target.value})}>
          <option disabled value="">Font</option>{['Arial','Calibri','Georgia','Times New Roman','Verdana'].map(x=><option key={x}>{x}</option>)}
        </select>
        <select aria-label="Font size" className="rounded border bg-white p-1" value={current.size||''} onChange={e=>change({size:Number(e.target.value)})}>
          <option disabled value="">Size</option>{[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72].map(x=><option key={x}>{x}</option>)}
        </select>
        <input type="color" aria-label="Text color" title="Text color" className="h-7 w-7" value={current.color||'#000000'} onChange={e=>change({color:e.target.value})}/>
      </>}
      {matches.map(({icon:Icon,...c})=><button key={c.name} title={c.name} aria-label={c.name} aria-pressed={'pressed' in c?c.pressed:undefined}
        className="flex items-center justify-center rounded hover:bg-slate-200 aria-pressed:bg-emerald-100 aria-pressed:text-emerald-900"
        onMouseDown={e=>e.preventDefault()} onClick={()=>{c.run();search('')}}>{query?c.name:<Icon size={17}/>}</button>)}
      {!matches.length&&'No matches'}
    </fieldset>}
    <button className="ml-auto" aria-label="Toggle toolbar" aria-expanded={!hidden} onClick={()=>collapse(!hidden)}>{hidden?<ChevronDown/>:<ChevronUp/>}</button>
  </div>
}
