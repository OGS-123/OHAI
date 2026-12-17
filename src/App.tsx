import {
  Cpu,
  Download,
  FolderGit2,
  LayoutGrid,
  Menu,
  Moon,
  Rocket,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ConfigureView } from './components/ConfigureView';
import { ExplorerView } from './components/ExplorerView';
import { ExportView } from './components/ExportView';
import { OverviewView } from './components/OverviewView';
import { RunnersView } from './components/RunnersView';
import { DEFAULT_CONFIG, MODEL_PRESETS, getRunner } from './repo/catalog';
import {
  buildSelfExtractingScript,
  exportRepoAsZip,
  generateRepository,
  triggerDownload,
} from './repo/generator';
import { sanitizeSlug, validateConfig } from './repo/validator';
import type { NavSection, RunnerId, StackConfig } from './repo/types';

const STORAGE_CONFIG_KEY = 'openhands-unified-config-v1';
const STORAGE_OVERRIDES_KEY = 'openhands-unified-overrides-v1';
const STORAGE_THEME_KEY = 'openhands-unified-theme-v1';

interface NavItem {
  id: NavSection;
  label: string;
  icon: typeof LayoutGrid;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'configure', label: 'Configure', icon: SlidersHorizontal },
  { id: 'explorer', label: 'Repository', icon: FolderGit2 },
  { id: 'runners', label: 'Runners', icon: Cpu },
  { id: 'export', label: 'Setup & Export', icon: Rocket },
];

function loadInitialConfig(): StackConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<StackConfig>) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function loadInitialOverrides(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function loadInitialDark(): boolean {
  try {
    const saved = window.localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return false;
  } catch {
    return false;
  }
}

export default function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [config, setConfig] = useState<StackConfig>(loadInitialConfig);
  const [overrides, setOverrides] = useState<Record<string, string>>(loadInitialOverrides);
  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [dark, setDark] = useState<boolean>(loadInitialDark);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      window.localStorage.setItem(STORAGE_THEME_KEY, dark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors
    }
  }, [dark]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_OVERRIDES_KEY, JSON.stringify(overrides));
    } catch {
      // Ignore storage quota errors
    }
  }, [overrides]);

  const files = useMemo(() => generateRepository(config, overrides), [config, overrides]);
  const checks = useMemo(() => validateConfig(config), [config]);
  const conflictCount = checks.filter((c) => c.severity === 'conflict').length;
  const overrideCount = Object.keys(overrides).length;
  const repoSlug = sanitizeSlug(config.repoName, 'openhands-free-gpu');

  function handleChange(patch: Partial<StackConfig>) {
    setConfig((prev) => ({ ...prev, ...patch }));
  }

  function handleSelectRunner(runnerId: RunnerId) {
    const runner = getRunner(runnerId);
    const recommendedModel = MODEL_PRESETS.find((m) => m.id === runner.recommendedModelId);
    setConfig((prev) => ({
      ...prev,
      runnerId,
      backend: runner.defaultBackend,
      flashAttn: runner.defaultFlashAttn,
      kvCacheQuant: runner.defaultFlashAttn === 'off' ? 'f16' : prev.kvCacheQuant,
      cloudRegion: runner.cloudProvider ? runner.defaultRegion : prev.cloudRegion,
      topology: !runner.supportsDocker && prev.topology === 'local-docker' ? 'hybrid' : prev.topology,
      ...(recommendedModel && runner.vramGb < 24 && prev.modelId === 'qwen3-coder-30b-a3b-q4'
        ? { modelId: recommendedModel.id, contextSize: recommendedModel.recommendedCtx }
        : {}),
    }));
  }

  function handleSelectModel(modelId: string, contextSize: number) {
    setConfig((prev) => ({ ...prev, modelId, contextSize }));
  }

  function handleResetConfig() {
    setConfig(DEFAULT_CONFIG);
    setOverrides({});
  }

  function handleOpenFile(path: string) {
    const match = files.find((f) => f.path === path);
    setSelectedPath(match ? match.path : files[0]?.path ?? 'README.md');
    setSection('explorer');
    setMobileNavOpen(false);
  }

  async function handleDownloadZip() {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const blob = await exportRepoAsZip(config, files);
      triggerDownload(blob, `${repoSlug}.zip`);
    } finally {
      setIsExporting(false);
    }
  }

  function handleDownloadScript() {
    const script = buildSelfExtractingScript(config, files);
    triggerDownload(new Blob([script], { type: 'text/x-shellscript;charset=utf-8' }), `create-${repoSlug}.sh`);
  }

  const sectionLabel = NAV_ITEMS.find((n) => n.id === section)?.label ?? 'Overview';

  function renderSidebarBody() {
    return (
      <div className="flex h-full flex-col justify-between">
        <div>
          <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setSection('overview');
                setMobileNavOpen(false);
              }}
              className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-50"
            >
              OpenHands Unified
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation"
              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <nav aria-label="Primary" className="space-y-1 p-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setMobileNavOpen(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'explorer' && (
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {files.length}
                    </span>
                  )}
                  {item.id === 'configure' && conflictCount > 0 && (
                    <span className="font-mono text-xs font-medium text-red-600 tabular-nums dark:text-red-400">
                      {conflictCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="mb-3 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
            {sanitizeSlug(config.owner, 'your-username')}/{repoSlug}
          </div>
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className="flex w-full items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span>{dark ? 'Light theme' : 'Dark theme'}</span>
            {dark ? (
              <Sun className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        {renderSidebarBody()}
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-64 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {renderSidebarBody()}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex min-h-screen flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-6 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="rounded p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <span className="hidden truncate font-mono text-xs sm:inline">{repoSlug}</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                {sectionLabel}
              </span>
              {section === 'explorer' && (
                <>
                  <span className="hidden md:inline" aria-hidden="true">/</span>
                  <span className="hidden max-w-xs truncate font-mono text-xs text-slate-500 md:inline dark:text-slate-400">
                    {selectedPath}
                  </span>
                </>
              )}
            </nav>
          </div>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={isExporting}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isExporting ? 'Exporting...' : 'Download ZIP'}</span>
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-7 sm:px-6 lg:px-8">
          {section === 'overview' && (
            <OverviewView
              config={config}
              files={files}
              onNavigate={setSection}
              onOpenFile={handleOpenFile}
              onDownloadZip={handleDownloadZip}
            />
          )}

          {section === 'configure' && (
            <ConfigureView
              config={config}
              onChange={handleChange}
              onSelectRunner={handleSelectRunner}
              onReset={handleResetConfig}
            />
          )}

          {section === 'explorer' && (
            <ExplorerView
              files={files}
              selectedPath={selectedPath}
              onSelectPath={setSelectedPath}
              overrides={overrides}
              onUpdateOverride={(path, content) =>
                setOverrides((prev) => ({ ...prev, [path]: content }))
              }
              onResetOverride={(path) =>
                setOverrides((prev) => {
                  const next = { ...prev };
                  delete next[path];
                  return next;
                })
              }
              onResetAllOverrides={() => setOverrides({})}
            />
          )}

          {section === 'runners' && (
            <RunnersView
              config={config}
              onSelectRunner={handleSelectRunner}
              onSelectModel={handleSelectModel}
            />
          )}

          {section === 'export' && (
            <ExportView
              config={config}
              files={files}
              overrideCount={overrideCount}
              onDownloadZip={handleDownloadZip}
              onDownloadScript={handleDownloadScript}
              onOpenFile={handleOpenFile}
              onOpenConfigure={() => setSection('configure')}
              isExporting={isExporting}
            />
          )}
        </main>
      </div>
    </div>
  );
}
