import {
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  Folder,
  Pencil,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBytes, triggerDownload } from '../repo/generator';
import type { GeneratedFile } from '../repo/types';
import { TOKEN_CLASS, tokenizeLine } from '../utils/highlight';
import { CopyButton } from './CopyButton';

interface ExplorerViewProps {
  files: GeneratedFile[];
  selectedPath: string;
  onSelectPath: (path: string) => void;
  overrides: Record<string, string>;
  onUpdateOverride: (path: string, content: string) => void;
  onResetOverride: (path: string) => void;
  onResetAllOverrides: () => void;
}

interface FolderGroup {
  folder: string;
  files: GeneratedFile[];
}

interface ParsedNotebook {
  cells: {
    cell_type: 'markdown' | 'code';
    source: string[] | string;
  }[];
}

export function ExplorerView({
  files,
  selectedPath,
  onSelectPath,
  overrides,
  onUpdateOverride,
  onResetOverride,
  onResetAllOverrides,
}: ExplorerViewProps) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [isEditing, setIsEditing] = useState(false);
  const [notebookMode, setNotebookMode] = useState<'preview' | 'raw'>('preview');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) =>
        f.path.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q),
    );
  }, [files, query]);

  const groups = useMemo<FolderGroup[]>(() => {
    const map = new Map<string, GeneratedFile[]>();
    for (const file of filtered) {
      const idx = file.path.lastIndexOf('/');
      const folder = idx === -1 ? '/' : file.path.slice(0, idx);
      const list = map.get(folder) ?? [];
      list.push(file);
      map.set(folder, list);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => (a === '/' ? 1 : b === '/' ? -1 : a.localeCompare(b)))
      .map(([folder, list]) => ({ folder, files: list }));
  }, [filtered]);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];
  const isNotebook = activeFile?.path.endsWith('.ipynb') ?? false;
  const isEdited = activeFile ? Object.prototype.hasOwnProperty.call(overrides, activeFile.path) : false;
  const overrideCount = Object.keys(overrides).length;

  const lines = useMemo(() => (activeFile ? activeFile.content.split('\n') : []), [activeFile]);

  const parsedNotebook = useMemo<ParsedNotebook | null>(() => {
    if (!isNotebook || !activeFile) return null;
    try {
      const parsed = JSON.parse(activeFile.content) as ParsedNotebook;
      return Array.isArray(parsed.cells) ? parsed : null;
    } catch {
      return null;
    }
  }, [isNotebook, activeFile]);

  function handleSelect(path: string) {
    onSelectPath(path);
    setIsEditing(false);
  }

  function handleDownloadSingle() {
    if (!activeFile) return;
    const name = activeFile.path.split('/').pop() ?? 'file.txt';
    triggerDownload(new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' }), name);
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Repository Explorer
          </h1>
          <p className="mt-1 text-sm text-slate-600 tabular-nums dark:text-slate-300">
            {files.length} generated files · Inspect or edit any file before exporting
            {overrideCount > 0 ? ` · ${overrideCount} custom edit${overrideCount > 1 ? 's' : ''}` : ''}
          </p>
        </div>
        {overrideCount > 0 && (
          <button
            type="button"
            onClick={onResetAllOverrides}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Discard all edits</span>
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-slate-200 bg-white lg:min-h-[680px] lg:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
        {/* File tree sidebar */}
        <aside className="flex flex-col border-b border-slate-200 lg:col-span-3 lg:border-r lg:border-b-0 dark:border-slate-800">
          <div className="border-b border-slate-200 p-3 dark:border-slate-800">
            <label className="relative block">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter files..."
                aria-label="Filter repository files"
                className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </label>
          </div>

          <div className="code-scroll max-h-72 flex-1 overflow-y-auto p-2 lg:max-h-[640px]">
            {groups.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No files match &ldquo;{query}&rdquo;.
              </div>
            ) : (
              groups.map((group) => {
                const isRoot = group.folder === '/';
                const isCollapsed = !isRoot && Boolean(collapsed[group.folder]);
                return (
                  <div key={group.folder} className="mb-2 last:mb-0">
                    {!isRoot && (
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsed((prev) => ({ ...prev, [group.folder]: !prev[group.folder] }))
                        }
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left font-mono text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        )}
                        <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{group.folder}</span>
                      </button>
                    )}

                    {!isCollapsed && (
                      <ul className={isRoot ? 'space-y-0.5' : 'mt-0.5 space-y-0.5 pl-4'}>
                        {group.files.map((file) => {
                          const name = file.path.split('/').pop() ?? file.path;
                          const active = activeFile?.path === file.path;
                          const modified = Object.prototype.hasOwnProperty.call(overrides, file.path);
                          return (
                            <li key={file.path}>
                              <button
                                type="button"
                                onClick={() => handleSelect(file.path)}
                                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-mono text-xs transition-colors ${
                                  active
                                    ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <FileCode2
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                      active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{name}</span>
                                </span>
                                {modified && (
                                  <span className="font-sans text-[11px] font-medium text-amber-600 shrink-0 dark:text-amber-400">
                                    Edited
                                  </span>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Code viewer pane */}
        {activeFile && (
          <div className="flex min-w-0 flex-col lg:col-span-9">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="min-w-0">
                <p className="truncate font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                  {activeFile.path}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {activeFile.category} · {lines.length} lines · {formatBytes(activeFile.content)}
                  {activeFile.executable ? ' · mode 0755' : ''}
                  {isEdited ? ' · Custom edit' : ''}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {activeFile.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isNotebook && !isEditing && (
                  <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => setNotebookMode('preview')}
                      className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                        notebookMode === 'preview'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Cells
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotebookMode('raw')}
                      className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                        notebookMode === 'raw'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Raw JSON
                    </button>
                  </div>
                )}

                {isEdited && (
                  <button
                    type="button"
                    onClick={() => {
                      onResetOverride(activeFile.path);
                      setIsEditing(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsEditing((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Pencil className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>{isEditing ? 'Done' : 'Edit'}</span>
                </button>

                <CopyButton text={activeFile.content} />

                <button
                  type="button"
                  onClick={handleDownloadSingle}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Save file</span>
                </button>
              </div>
            </div>

            {isEditing ? (
              <textarea
                value={activeFile.content}
                onChange={(e) => onUpdateOverride(activeFile.path, e.target.value)}
                spellCheck={false}
                aria-label={`Edit ${activeFile.path}`}
                className="code-scroll min-h-[540px] flex-1 resize-none bg-slate-950 p-5 font-mono text-[13px] leading-6 text-slate-100 focus:outline-none"
              />
            ) : isNotebook && notebookMode === 'preview' && parsedNotebook ? (
              <div className="code-scroll max-h-[640px] flex-1 space-y-5 overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
                {parsedNotebook.cells.map((cell, index) => {
                  const src = Array.isArray(cell.source) ? cell.source.join('') : cell.source;
                  if (cell.cell_type === 'markdown') {
                    return (
                      <div
                        key={index}
                        className="border-b border-slate-200 pb-4 text-sm leading-relaxed text-slate-700 dark:border-slate-800 dark:text-slate-300"
                      >
                        {src.split('\n').map((ln, i) => {
                          if (ln.startsWith('# ')) {
                            return (
                              <h2 key={i} className="text-lg font-bold text-slate-900 dark:text-slate-50">
                                {ln.slice(2)}
                              </h2>
                            );
                          }
                          if (ln.startsWith('## ')) {
                            return (
                              <h3 key={i} className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {ln.slice(3)}
                              </h3>
                            );
                          }
                          if (!ln.trim()) return <div key={i} className="h-2" />;
                          return (
                            <p key={i} className="mt-1">
                              {ln}
                            </p>
                          );
                        })}
                      </div>
                    );
                  }
                  return (
                    <div key={index} className="overflow-hidden rounded-md border border-slate-800 bg-[#0d1117]">
                      <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-1.5 text-[11px] font-mono text-slate-400">
                        <span>Cell {index + 1} · Python / Shell</span>
                        <CopyButton
                          text={src}
                          className="border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-800"
                        />
                      </div>
                      <pre className="code-scroll overflow-x-auto p-4 font-mono text-xs leading-6 text-slate-200">
                        <code>{src}</code>
                      </pre>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="code-scroll max-h-[640px] flex-1 overflow-auto bg-[#0d1117] py-4">
                <table className="w-full border-collapse font-mono text-[12.5px] leading-6">
                  <tbody>
                    {lines.map((line, idx) => {
                      const tokens = tokenizeLine(line, activeFile.language);
                      return (
                        <tr key={idx} className="hover:bg-white/[0.03]">
                          <td className="w-12 select-none pr-4 pl-4 text-right align-top text-slate-600 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="pr-6 whitespace-pre">
                            {tokens.map((tok, ti) => (
                              <span key={ti} className={TOKEN_CLASS[tok.kind]}>
                                {tok.text}
                              </span>
                            ))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
