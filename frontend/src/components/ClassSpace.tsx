import { useState } from 'react';
import { BookOpen, ClipboardList, FileText } from 'lucide-react';
import ClassroomBoard from './ClassroomBoard';

const sections = [
  { id: 'stream', label: 'Class feed', icon: BookOpen },
  { id: 'assignments', label: 'Assignments', icon: ClipboardList },
  { id: 'notes', label: 'Notes', icon: FileText },
] as const;
type Section = typeof sections[number]['id'];
export default function ClassSpace() {
  const [section, setSection] = useState<Section>('stream');
  return <section className="mx-auto w-full min-w-0 max-w-6xl space-y-3 sm:space-y-4">
    <header className="border-b border-border pb-4 text-text">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Class Space</h1>
    </header>
    <nav aria-label="Class Space" className="grid grid-cols-3 border-b border-border sm:flex sm:gap-4">
      {sections.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={section === id ? 'page' : undefined}
        onClick={() => setSection(id)}
        className={`flex min-h-11 min-w-0 items-center justify-center gap-2 border-b-2 px-2 text-center text-xs font-semibold sm:px-3 sm:text-sm ${section === id ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:bg-surface-muted hover:text-text'}`}>
        <Icon size={17} className="hidden shrink-0 sm:block" aria-hidden="true" /><span>{label}</span>
      </button>)}
    </nav>
    <div className="min-w-0 rounded-lg border border-border bg-surface">
      <ClassroomBoard embedded view={section} onNoteShared={() => setSection('notes')} />
    </div>
  </section>;
}
