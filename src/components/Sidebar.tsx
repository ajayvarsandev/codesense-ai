import { FileCode, Loader2, Plus, X } from 'lucide-react';
import type { FileData } from '../types';

interface SidebarProps {
  files: FileData[];
  activeFileId: string | null;
  onFileSelect: (id: string) => void;
  onImport: () => void;
  onRemoveFile: (id: string) => void;
}

export function Sidebar({ files, activeFileId, onFileSelect, onImport, onRemoveFile }: SidebarProps) {
  return (
    <aside className="files-pane" aria-labelledby="files-title">
      <div className="pane-heading">
        <h2 id="files-title">Files</h2>
        <button className="icon-button" onClick={onImport} aria-label="Add files" title="Add files"><Plus size={18} /></button>
      </div>
      {files.length === 0 ? <p className="files-empty">No files imported</p> : (
        <ul className="file-list" aria-label="Imported files">
          {files.map(file => (
            <li className="file-row" key={file.id} data-active={file.id === activeFileId || undefined}>
              <button className="file-select" onClick={() => onFileSelect(file.id)} aria-current={file.id === activeFileId || undefined} title={file.name}>
                <FileCode size={15} aria-hidden="true" /><span>{file.name}</span>
              </button>
              {file.isAnalyzing || file.isDebugging
                ? <span className="file-progress" role="status" aria-label={`Reviewing ${file.name}`}><Loader2 size={14} className="spinner" aria-hidden="true" /></span>
                : <button className="icon-button file-remove" onClick={() => onRemoveFile(file.id)} aria-label={`Remove ${file.name}`} title={`Remove ${file.name}`}><X size={14} /></button>}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
