import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Code2, FileCode, GitCompareArrows, Loader2, LogOut, Settings, Upload } from 'lucide-react';
import { useDropzone } from 'react-dropzone';
import { AuthForm } from './components/auth/AuthForm';
import { DiffViewer } from './components/DiffViewer';
import { ReviewPanel } from './components/ReviewPanel';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { analyzeCode, debugCode } from './services/api';
import type { CodeIssue, FileData, ReviewOptions, User } from './types';

const CodeEditor = lazy(() => import('./components/CodeEditor'));

function Wordmark() {
  return (
    <span className="wordmark">
      <span className="wordmark-icon"><Code2 size={17} aria-hidden="true" /></span>
      Debugr
    </span>
  );
}

function getLanguage(fileName: string) {
  const extension = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : undefined;
  if (extension === 'js' || extension === 'jsx') return 'javascript';
  if (extension === 'ts' || extension === 'tsx') return 'typescript';
  if (extension === 'py') return 'python';
  return extension || 'text';
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/me', { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (data?.user) setUser(data.user); })
      .catch(() => null)
      .finally(() => { if (!controller.signal.aborted) setIsAuthLoading(false); });
    return () => controller.abort();
  }, []);

  if (isAuthLoading) {
    return <div className="page-loading" role="status"><Loader2 className="spinner" size={22} aria-hidden="true" />Loading workspace…</div>;
  }

  if (!user) {
    return (
      <main className="auth-page">
        <div className="auth-frame">
          <Wordmark />
          <AuthForm mode={authMode} onSuccess={setUser} onToggleMode={() => setAuthMode(mode => mode === 'login' ? 'register' : 'login')} />
        </div>
      </main>
    );
  }

  return <Workspace key={user.id} user={user} onLogout={() => setUser(null)} />;
}

function Workspace({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [files, setFiles] = useState<FileData[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'code' | 'diff'>('code');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<ReviewOptions>({ autoFix: false, deepDebug: true });
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const nextFileId = useRef(0);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const editorPane = useRef<HTMLElement>(null);
  const activeFile = files.find(file => file.id === activeFileId);
  const isReviewing = activeFile?.isAnalyzing || activeFile?.isDebugging;

  const handleLogout = async () => {
    setWorkspaceError(null);
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Logout failed');
      onLogout();
    } catch {
      setWorkspaceError('Unable to sign out. Please try again.');
    }
  };

  const handleFileUpload = useCallback(async (acceptedFiles: File[]) => {
    setWorkspaceError(null);
    const results = await Promise.allSettled(acceptedFiles.map(async (file): Promise<FileData> => ({
      id: String(++nextFileId.current),
      name: file.name,
      content: await file.text(),
      language: getLanguage(file.name),
    })));
    const imported = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
    if (imported.length < acceptedFiles.length) setWorkspaceError('Some files could not be read.');
    if (imported.length > 0) {
      setFiles(previous => [...previous, ...imported]);
      setActiveFileId(previous => previous ?? imported[0].id);
    }
  }, []);

  const { getRootProps, getInputProps, open: openFilePicker, isDragActive } = useDropzone({
    onDrop: handleFileUpload,
    noClick: true,
    noKeyboard: true,
  });

  const selectFile = (id: string | null) => {
    setActiveFileId(id);
    setViewMode('code');
  };

  const removeFile = (id: string) => {
    const remaining = files.filter(file => file.id !== id);
    setFiles(previous => previous.filter(file => file.id !== id));
    if (activeFileId === id) selectFile(remaining[0]?.id ?? null);
  };

  const updateFile = (id: string, changes: Partial<FileData>) => {
    setFiles(previous => previous.map(file => file.id === id ? { ...file, ...changes } : file));
  };

  const runReview = async (mode: 'analyze' | 'debug') => {
    if (!activeFile || isReviewing) return;
    const { id, content, name } = activeFile;
    const loadingKey = mode === 'analyze' ? 'isAnalyzing' : 'isDebugging';
    updateFile(id, { [loadingKey]: true, reviewError: undefined });
    try {
      const review = await (mode === 'analyze' ? analyzeCode : debugCode)(content, name, settings);
      const selectedIssue = settings.autoFix ? review.issues.find(issue =>
        issue.type === 'style' && issue.severity === 'low' && issue.refactoredCode !== undefined,
      ) : undefined;
      updateFile(id, { review, reviewMode: mode, selectedIssue });
    } catch (error) {
      updateFile(id, { reviewError: error instanceof Error ? error.message : 'Unable to review this file' });
    } finally {
      updateFile(id, { [loadingKey]: false });
    }
  };

  const previewRefactor = (issue: CodeIssue) => {
    if (!activeFile) return;
    updateFile(activeFile.id, { selectedIssue: issue });
    setViewMode('diff');
    editorPane.current?.focus({ preventScroll: true });
    editorPane.current?.scrollIntoView({ block: 'nearest' });
  };

  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(name => name[0]).join('').toUpperCase();
  const lineCount = activeFile?.content.split(/\r\n|\n|\r/).length;

  return (
    <div className="app-shell">
      <header className="app-bar">
        <Wordmark />
        <div className="account-controls">
          <span className="account" title={user.name}>
            <span className="account-initials" aria-hidden="true">{initials}</span>
            <span className="account-name">{user.name}</span>
          </span>
          <button ref={settingsButton} className="icon-button" onClick={() => setIsSettingsOpen(true)} aria-label="Settings" title="Settings"><Settings size={17} /></button>
          <button className="icon-button" onClick={handleLogout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </header>
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => { setIsSettingsOpen(false); settingsButton.current?.focus(); }}
        settings={settings}
        onUpdate={(key, value) => setSettings(previous => ({ ...previous, [key]: value }))}
      />
      {workspaceError && <p role="alert" className="workspace-error">{workspaceError}</p>}
      <div {...getRootProps({ className: 'workspace-grid', 'data-dragging': isDragActive || undefined })}>
        <input {...getInputProps({ id: 'file-input', 'aria-label': 'Import source files' })} />
        <Sidebar files={files} activeFileId={activeFileId} onFileSelect={selectFile} onImport={openFilePicker} onRemoveFile={removeFile} />
        <main ref={editorPane} className="editor-pane" aria-labelledby="editor-title" tabIndex={-1}>
          <div className="editor-toolbar">
            <h1 id="editor-title" title={activeFile?.name}>
              {activeFile && <FileCode size={17} aria-hidden="true" />}
              <span>{activeFile?.name ?? 'Editor'}</span>
            </h1>
            <div className="editor-actions">
              <button className="button button-primary" disabled={!activeFile || isReviewing} onClick={() => runReview('analyze')}>
                {activeFile?.isAnalyzing && <Loader2 className="spinner" size={14} aria-hidden="true" />}Analyze
              </button>
              <button className="button" disabled={!activeFile || isReviewing} onClick={() => runReview('debug')}>
                {activeFile?.isDebugging && <Loader2 className="spinner" size={14} aria-hidden="true" />}Debug
              </button>
            </div>
          </div>
          {activeFile && (
            <div className="editor-view-bar">
              <div className="editor-view-options" role="group" aria-label="Editor view">
                {(['Code', 'Diff'] as const).map(label => {
                  const mode = label === 'Code' ? 'code' : 'diff';
                  return <button key={mode} onClick={() => setViewMode(mode)} aria-pressed={viewMode === mode}>{label}</button>;
                })}
              </div>
              <span className="editor-meta">{activeFile.language} <span aria-hidden="true">·</span> {lineCount} {lineCount === 1 ? 'line' : 'lines'}</span>
            </div>
          )}
          <div className="editor-body" id="editor-content">
            {!activeFile && (
              <div className="empty-editor">
                <span className="empty-icon"><FileCode size={23} aria-hidden="true" /></span>
                <h2>Open a source file</h2>
                <p>Drop files here or choose them from your device.</p>
                <button className="button button-primary" onClick={openFilePicker}><Upload size={15} aria-hidden="true" />Import files</button>
              </div>
            )}
            {activeFile && viewMode === 'code' && (
              <Suspense fallback={<p className="editor-placeholder" role="status">Loading code…</p>}>
                <CodeEditor code={activeFile.content} language={activeFile.language} issues={activeFile.review?.issues} />
              </Suspense>
            )}
            {activeFile && viewMode === 'diff' && (
              activeFile.selectedIssue?.refactoredCode !== undefined
                ? <DiffViewer original={activeFile.content} modified={activeFile.selectedIssue.refactoredCode} />
                : <div className="empty-editor"><span className="empty-icon"><GitCompareArrows size={23} aria-hidden="true" /></span><p>Choose a suggested fix in Findings to see the diff.</p></div>
            )}
          </div>
        </main>
        <ReviewPanel file={activeFile} onPreviewRefactor={previewRefactor} />
      </div>
    </div>
  );
}
