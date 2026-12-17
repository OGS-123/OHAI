import { ArrowUpDown, Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MODEL_PRESETS, RUNNER_PROFILES, getRunner } from '../repo/catalog';
import { estimateVramFor } from '../repo/validator';
import type { RunnerCategory, RunnerId, StackConfig } from '../repo/types';

interface RunnersViewProps {
  config: StackConfig;
  onSelectRunner: (runnerId: RunnerId) => void;
  onSelectModel: (modelId: string, contextSize: number) => void;
}

type FilterOption = 'all' | 'free' | RunnerCategory;

export function RunnersView({ config, onSelectRunner, onSelectModel }: RunnersViewProps) {
  const [filter, setFilter] = useState<FilterOption>('all');
  const [sortDesc, setSortDesc] = useState(true);
  const activeRunner = getRunner(config.runnerId);

  const visibleRunners = useMemo(() => {
    const list = RUNNER_PROFILES.filter((r) => {
      if (filter === 'all') return true;
      if (filter === 'free') return r.category === 'free-notebook' || r.category === 'free-workspace';
      return r.category === filter;
    });
    return [...list].sort((a, b) => (sortDesc ? b.vramGb - a.vramGb : a.vramGb - b.vramGb));
  }, [filter, sortDesc]);

  function fitCell(gb: number, fit: 'fits' | 'tight' | 'overflow') {
    const label = fit === 'overflow' ? 'Too large' : fit === 'tight' ? 'Tight' : 'Fits';
    const cls =
      fit === 'overflow'
        ? 'text-red-600 dark:text-red-400'
        : fit === 'tight'
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-700 dark:text-emerald-400';
    return (
      <span className={`font-mono text-xs font-medium tabular-nums ${cls}`}>
        {gb.toFixed(1)} GB · {label}
      </span>
    );
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            GPU Runners &amp; Model Fit
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Compare zero-cost third-party GPU notebooks against self-hosted Linux hosts and CML-provisioned spot VMs.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
          {(
            [
              { value: 'all', label: 'All runners' },
              { value: 'free', label: 'Free tiers' },
              { value: 'self-hosted', label: 'Self-hosted' },
              { value: 'cloud-spot', label: 'Cloud spot' },
            ] as { value: FilterOption; label: string }[]
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setFilter(tab.value)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.value
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Runner matrix */}
      <section className="space-y-3">
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[880px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-4 py-3">Runner</th>
                <th className="px-4 py-3">GPU</th>
                <th className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => setSortDesc((s) => !s)}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>VRAM</span>
                    <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3">Cost &amp; quota</th>
                <th className="px-4 py-3">Docker</th>
                <th className="px-4 py-3">CML integration</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleRunners.map((r) => {
                const selected = r.id === config.runnerId;
                return (
                  <tr
                    key={r.id}
                    className={`align-top transition-colors ${
                      selected
                        ? 'bg-blue-50/60 dark:bg-blue-950/25'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{r.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{r.categoryLabel}</p>
                      <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {r.caveats}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-300">
                      <p className="font-medium">{r.gpuModel}</p>
                      <p className="mt-0.5 font-mono text-slate-500 tabular-nums dark:text-slate-400">
                        SM {r.computeCap} · {r.systemRamGb} GB RAM
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-sm font-medium text-slate-900 tabular-nums dark:text-slate-100">
                      {r.vramGb} GB
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-slate-300">
                      <p className="font-medium">{r.costLabel}</p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">{r.quotaLabel}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-400">
                      {r.supportsDocker ? 'Yes (Compose)' : 'No (native CLI)'}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {r.cmlModeLabel}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {selected ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Selected</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectRunner(r.id)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Select runner
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Model compatibility matrix for active runner */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Free GGUF Model Fit on {activeRunner.name}
          </h2>
          <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Calculated for {activeRunner.vramGb} GB VRAM · {config.kvCacheQuant} KV cache · full GPU offload
          </span>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-4 py-3">Model</th>
                <th className="px-4 py-3">Parameters</th>
                <th className="px-4 py-3 text-right">Weights</th>
                <th className="px-4 py-3 text-right">At 16K ctx</th>
                <th className="px-4 py-3 text-right">At 32K ctx</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {MODEL_PRESETS.map((m) => {
                const est16 = estimateVramFor(
                  m,
                  activeRunner.vramGb,
                  activeRunner.gpuCount,
                  16384,
                  config.kvCacheQuant,
                  99,
                  1,
                  activeRunner.defaultBackend,
                );
                const est32 = estimateVramFor(
                  m,
                  activeRunner.vramGb,
                  activeRunner.gpuCount,
                  32768,
                  config.kvCacheQuant,
                  99,
                  1,
                  activeRunner.defaultBackend,
                );
                const selected = config.modelId === m.id;
                const bestCtx = est32.fit !== 'overflow' ? 32768 : 16384;

                return (
                  <tr
                    key={m.id}
                    className={`transition-colors ${
                      selected
                        ? 'bg-blue-50/60 dark:bg-blue-950/25'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{m.label}</p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{m.hfRepo}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {m.paramsLabel} · {m.quant}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
                      {m.weightsGb.toFixed(1)} GB
                    </td>
                    <td className="px-4 py-3 text-right">{fitCell(est16.totalGpuGb, est16.fit)}</td>
                    <td className="px-4 py-3 text-right">{fitCell(est32.totalGpuGb, est32.fit)}</td>
                    <td className="px-4 py-3 text-right">
                      {selected ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Active</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectModel(m.id, bestCtx)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Use model
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
