import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { UPSTREAM_REPOS, getModel, getRunner } from '../repo/catalog';
import { estimateVram, sanitizeSlug, validateConfig } from '../repo/validator';
import type { GeneratedFile, NavSection, StackConfig } from '../repo/types';
import { ArchitectureDiagram } from './ArchitectureDiagram';

interface OverviewViewProps {
  config: StackConfig;
  files: GeneratedFile[];
  onNavigate: (section: NavSection) => void;
  onOpenFile: (path: string) => void;
  onDownloadZip: () => void;
}

export function OverviewView({
  config,
  files,
  onNavigate,
  onOpenFile,
  onDownloadZip,
}: OverviewViewProps) {
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  const vram = estimateVram(config);
  const checks = validateConfig(config);
  const conflicts = checks.filter((c) => c.severity === 'conflict').length;
  const warnings = checks.filter((c) => c.severity === 'warning').length;
  const repoSlug = `${sanitizeSlug(config.owner, 'your-username')}/${sanitizeSlug(config.repoName, 'openhands-free-gpu')}`;
  const totalLines = files.reduce((sum, f) => sum + f.content.split('\n').length, 0);

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col justify-between gap-6 border-b border-slate-200 pb-7 lg:flex-row lg:items-end dark:border-slate-800">
        <div className="max-w-3xl">
          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
            {repoSlug} · {config.visibility} · {config.license}
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50">
            OpenHands, llama.cpp, and CML in one GitHub repository
          </h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
            A ready-to-push repository uniting OpenHands with free open-weight GGUF models served by
            llama.cpp and ephemeral third-party GPU runners orchestrated through CML. Customize the
            runner, model, and security policy below, inspect every generated file, and export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('configure')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <span>Configure Stack</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <span>Browse Files</span>
            <ArrowRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 4-column unboxed spec strip */}
      <section aria-label="Active stack summary" className="grid grid-cols-2 gap-x-8 gap-y-6 lg:grid-cols-4">
        <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Generated files</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
            {files.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {totalLines.toLocaleString()} lines · {config.integration === 'containers-only' ? 'no submodules' : '3 submodules'}
          </p>
        </div>

        <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Target GPU runner</p>
          <p className="mt-1.5 truncate text-lg font-semibold text-slate-900 dark:text-slate-50">
            {runner.shortName}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {runner.gpuModel} · {runner.costLabel}
          </p>
        </div>

        <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Estimated VRAM</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
            {vram.totalGpuGb.toFixed(1)} GB
          </p>
          <p
            className={`mt-1 text-xs font-medium tabular-nums ${
              vram.fit === 'overflow'
                ? 'text-red-600 dark:text-red-400'
                : vram.fit === 'tight'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {vram.fit === 'overflow' ? 'Exceeds' : vram.fit === 'tight' ? 'Tight on' : 'Fits'} {runner.vramGb} GB · {model.alias}
          </p>
        </div>

        <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Compatibility checks</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
            {conflicts === 0 && warnings === 0 ? 'All pass' : conflicts > 0 ? `${conflicts} conflict` : `${warnings} warning`}
            {conflicts > 1 ? 's' : conflicts === 0 && warnings > 1 ? 's' : ''}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => onNavigate('configure')}
              className="text-blue-600 hover:underline dark:text-blue-400"
            >
              Review {checks.length} checks
            </button>
          </p>
        </div>
      </section>

      {/* Interactive topology diagram */}
      <section>
        <ArchitectureDiagram config={config} onOpenFile={onOpenFile} />
      </section>

      {/* Upstream repositories table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            01. Combined Upstream Repositories
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Original licenses preserved in THIRD_PARTY_NOTICES.md
          </span>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-4 py-3">Repository</th>
                <th className="px-4 py-3">Role in unified stack</th>
                <th className="px-4 py-3">Integration path</th>
                <th className="px-4 py-3 text-right">License</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {UPSTREAM_REPOS.map((repo) => (
                <tr key={repo.id} className="align-top transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3.5">
                    <a
                      href={repo.canonicalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                    >
                      <span>{repo.name}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    </a>
                    <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {repo.canonicalUrl.replace('https://', '')}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                    <p>{repo.role}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{repo.notes}</p>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                    {config.integration !== 'containers-only' && <p>{repo.submodulePath}</p>}
                    <p className="mt-0.5 text-slate-500 dark:text-slate-400">{repo.containerOrAction}</p>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-600 dark:text-slate-400">
                    {repo.license}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Operating modes summary (clean 3-column hairline grid, no nested cards) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            02. Three Ways to Run the Generated Repository
          </h2>
          <button
            type="button"
            onClick={onDownloadZip}
            className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Download ready-to-push ZIP
          </button>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          <div className="p-5">
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">Headless CI/CD</p>
            <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Free Notebook Runner
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Open the Kaggle or Colab notebook to attach a free GPU with{' '}
              <code className="text-xs">cml runner launch</code>. Dispatch a task or post{' '}
              <code className="text-xs">/openhands</code> on an issue; OpenHands edits on a branch
              and posts a CML report.
            </p>
          </div>
          <div className="p-5">
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">Split Tunnel</p>
            <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Local UI + Remote Free GPU
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Free notebooks lack Docker, so run <code className="text-xs">llama-server</code> on
              Kaggle/Colab behind an authenticated Cloudflare or Tailscale tunnel and drive the full
              OpenHands Web UI + sandbox from your own laptop.
            </p>
          </div>
          <div className="p-5">
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">Full Docker</p>
            <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Single GPU Host or Cloud Spot
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              On a Linux machine with NVIDIA Container Toolkit—or an AWS/GCP/Azure spot VM spawned
              by CML—run <code className="text-xs">make up</code> to launch both{' '}
              <code className="text-xs">llama-server</code> and OpenHands together via Docker
              Compose.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
