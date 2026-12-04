import { useCallback, useEffect, useRef, useState } from 'react';
import { Bug, CheckCircle2, Chrome, Code2, FileCode, Loader2, LogOut, Search, Settings, Upload } from 'lucide-react';
import { AuthForm } from './components/auth/AuthForm';
import { CodeEditor } from './components/CodeEditor';
import { DiffViewer } from './components/DiffViewer';
import { ReviewPanel } from './components/ReviewPanel';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { analyzeCode, debugCode } from './services/api';
import type { CodeIssue, FileData, ReviewOptions, User } from './types';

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
    return <div className="h-screen bg-bg-main flex items-center justify-center"><Loader2 className="animate-spin text-blue-500" size={48} /></div>;
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-bg-main flex flex-col items-center justify-center p-6 py-12 overflow-y-auto">
        <div className="mb-10 text-center w-full max-w-md">
          <div className="w-16 h-16 sm:w-20 sm:h-20 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-3xl flex items-center justify-center shadow-2xl shadow-blue-500/20 mx-auto mb-6"><Code2 size={40} className="text-white" /></div>
          <h1 className="text-4xl sm:text-5xl font-display font-bold text-white tracking-tight mb-3">Debugr</h1>
          <p className="text-slate-500 font-medium text-base sm:text-lg">The next generation of code analysis</p>
        </div>
        <AuthForm mode={authMode} onSuccess={setUser} onToggleMode={() => setAuthMode(mode => mode === 'login' ? 'register' : 'login')} />
      </div>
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
  };

  return (
    <div className="flex h-screen bg-[#020617] text-slate-200 overflow-hidden font-sans">
      <Sidebar files={files} activeFileId={activeFileId} onFileSelect={selectFile} onFileUpload={handleFileUpload} onRemoveFile={removeFile} />
      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} settings={settings} onUpdate={(key, value) => setSettings(previous => ({ ...previous, [key]: value }))} />
      <main className="flex-1 flex flex-col min-w-0 bg-bg-main">
        <header className="h-16 glass-panel border-b flex items-center justify-between px-6 z-10">
          <div className="flex items-center gap-6 min-w-0">
            <div className="flex bg-slate-900/50 rounded-xl p-1 border border-border-subtle shadow-inner">
              {(['code', 'diff'] as const).map(mode => (
                <button key={mode} onClick={() => setViewMode(mode)} aria-pressed={viewMode === mode} className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-all duration-300 tracking-wide uppercase ${viewMode === mode ? 'bg-slate-800 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}>{mode}</button>
              ))}
            </div>
            {activeFile && (
              <div className="flex min-w-0 items-center gap-3 px-4 py-1.5 bg-slate-900/30 rounded-full border border-border-subtle">
                <FileCode size={14} className="shrink-0 text-blue-400" />
                <span className="truncate text-xs font-semibold text-slate-300" title={activeFile.name}>{activeFile.name}</span>
                <span className="w-1 h-1 rounded-full bg-slate-700" />
                <span className="text-[10px] font-bold text-slate-50 uppercase tracking-widest opacity-60">{activeFile.language}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <button disabled={!activeFile || isReviewing} onClick={() => runReview('analyze')} className="btn-secondary h-9 text-xs">{activeFile?.isAnalyzing ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}Analyze</button>
              <button disabled={!activeFile || isReviewing} onClick={() => runReview('debug')} className="btn-primary h-9 text-xs">{activeFile?.isDebugging ? <Loader2 size={14} className="animate-spin" /> : <Bug size={14} />}Debug</button>
            </div>
            <div className="w-px h-6 bg-border-subtle mx-1" />
            <div className="flex items-center gap-1">
              <div className="flex items-center gap-3 px-3 py-1.5 bg-slate-900/50 rounded-xl border border-border-subtle mr-2">
                <div className="w-6 h-6 bg-blue-500/20 rounded-lg flex items-center justify-center"><Chrome size={14} className="text-blue-400" /></div>
                <span className="text-xs font-bold text-slate-300">{user.name}</span>
              </div>
              <button onClick={() => setIsSettingsOpen(true)} className="btn-ghost" aria-label="Settings"><Settings size={18} /></button>
              <button onClick={handleLogout} className="btn-ghost text-red-400 hover:text-red-300 hover:bg-red-500/10" aria-label="Sign out"><LogOut size={18} /></button>
            </div>
          </div>
        </header>
        {workspaceError && <p role="alert" className="px-6 py-3 text-sm text-red-400">{workspaceError}</p>}
        <div className="flex-1 flex min-h-0">
          <div className="flex-1 relative min-w-0">
            {!activeFile && <EmptyWorkspace onUpload={() => document.getElementById('file-input')?.click()} />}
            {activeFile && viewMode === 'code' && <CodeEditor code={activeFile.content} language={activeFile.language} issues={activeFile.review?.issues} />}
            {activeFile && viewMode === 'diff' && (
              activeFile.selectedIssue?.refactoredCode !== undefined
                ? <DiffViewer original={activeFile.content} modified={activeFile.selectedIssue.refactoredCode} />
                : <p className="p-8 text-sm text-slate-400">Choose a finding with a suggested refactor to compare changes.</p>
            )}
          </div>
          <div className="w-96 border-l border-border-subtle h-full overflow-hidden flex flex-col">
            {activeFile?.reviewError && <p role="alert" className="px-6 py-3 text-sm text-red-400">{activeFile.reviewError}</p>}
            <div className="flex-1 min-h-0">
              <ReviewPanel review={activeFile?.review} onApplyRefactor={previewRefactor} mode={activeFile?.reviewMode} isReviewing={isReviewing} />
            </div>
          </div>
        </div>
        <footer className="h-8 bg-slate-950 border-t border-border-subtle px-6 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em]">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2"><div className="w-1.5 h-1.5 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]" /><span>Workspace Ready</span></div>
            {activeFile && <div className="flex items-center gap-2 border-l border-border-subtle pl-6"><CheckCircle2 size={12} className="text-slate-600" /><span>{activeFile.content.split(/\r\n|\n|\r/).length} Lines</span></div>}
          </div>
          <div className="flex items-center gap-6"><span>UTF-8</span><span>Gemini</span></div>
        </footer>
      </main>
    </div>
  );
}

function EmptyWorkspace({ onUpload }: { onUpload: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center h-full text-center p-12">
      <div className="relative mb-12"><div className="absolute inset-0 bg-blue-500/20 blur-[100px] rounded-full" /><div className="relative w-32 h-32 bg-slate-900 rounded-[2.5rem] flex items-center justify-center border border-border-subtle shadow-2xl"><Code2 size={64} className="text-slate-700" /></div></div>
      <h2 className="text-3xl font-bold text-slate-100 tracking-tight mb-4">Ready to Review</h2>
      <p className="text-slate-500 max-w-sm leading-relaxed mb-12">Upload your code files or drag them into the workspace to start your AI-powered code analysis.</p>
      <button onClick={onUpload} className="btn-primary px-10 py-4 text-base rounded-2xl"><Upload size={20} />Get Started</button>
    </div>
  );
}
