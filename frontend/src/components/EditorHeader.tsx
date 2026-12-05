import { ArrowLeft, FileText, Sheet } from 'lucide-react';
import './office-editor.css';

type Props = {
  kind: 'word' | 'sheet';
  filename: string;
  count: number;
  busy: boolean;
  onSave: () => void;
  onClose: () => void;
};

export function EditorHeader({ kind, filename, count, busy, onSave, onClose }: Props) {
  const Icon = kind === 'word' ? FileText : Sheet;
  return <header className="office-header">
    <button className="office-back" aria-label="Close editor" title="Back to chat" disabled={busy} onClick={onClose}>
      <ArrowLeft size={20} aria-hidden="true" />
    </button>
    <Icon className="office-file-icon" size={21} aria-hidden="true" />
    <div className="office-file">
      <strong title={filename}>{filename}</strong>
      <span role="status">{busy ? 'Sending to chat…' : count ? 'Unsaved changes' : kind === 'word' ? 'CatDocs' : 'CatSheets'}</span>
    </div>
    <button className="office-send" disabled={busy || count < 1 || count > 500} onClick={onSave}>
      {busy ? 'Sending…' : 'Send edited copy'}
    </button>
  </header>;
}
