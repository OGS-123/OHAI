import { RotateCcw } from 'lucide-react';
import { MODEL_PRESETS, RUNNER_PROFILES, getModel, getRunner } from '../repo/catalog';
import { estimateVram, validateConfig } from '../repo/validator';
import type {
  ExecutionTopology,
  FlashAttnMode,
  GpuBackend,
  IntegrationStrategy,
  KvCacheQuant,
  RunnerId,
  StackConfig,
  TunnelProvider,
} from '../repo/types';
import { VramMeter } from './VramMeter';

interface ConfigureViewProps {
  config: StackConfig;
  onChange: (patch: Partial<StackConfig>) => void;
  onSelectRunner: (runnerId: RunnerId) => void;
  onReset: () => void;
}

const INPUT_CLASS =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400';

const LABEL_CLASS = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';

export function ConfigureView({ config, onChange, onSelectRunner, onReset }: ConfigureViewProps) {
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  const vram = estimateVram(config);
  const checks = validateConfig(config);

  const conflicts = checks.filter((c) => c.severity === 'conflict').length;
  const warnings = checks.filter((c) => c.severity === 'warning').length;

  function renderSegment<T extends string>(
    value: T,
    options: { value: T; label: string }[],
    onPick: (val: T) => void,
    ariaLabel: string,
  ) {
    return (
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        className="inline-flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950"
      >
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onPick(opt.value)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Configure Unified Stack
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Every change updates workflows, scripts, Docker Compose, notebooks, and VRAM math immediately.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset defaults</span>
        </button>
      </header>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left: Form sections */}
        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white lg:col-span-8 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {/* 01. Repository Identity */}
          <section className="space-y-5 p-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                01. Repository Identity
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Used in .env.example, notebooks, README, CML launch URLs, and export commands.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="cfg-owner" className={LABEL_CLASS}>
                  GitHub owner or org
                </label>
                <input
                  id="cfg-owner"
                  type="text"
                  value={config.owner}
                  onChange={(e) => onChange({ owner: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="your-username"
                />
              </div>
              <div>
                <label htmlFor="cfg-repo" className={LABEL_CLASS}>
                  Repository name
                </label>
                <input
                  id="cfg-repo"
                  type="text"
                  value={config.repoName}
                  onChange={(e) => onChange({ repoName: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="openhands-free-gpu"
                />
              </div>
              <div>
                <label htmlFor="cfg-branch" className={LABEL_CLASS}>
                  Default branch
                </label>
                <input
                  id="cfg-branch"
                  type="text"
                  value={config.defaultBranch}
                  onChange={(e) => onChange({ defaultBranch: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="main"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className={LABEL_CLASS}>Visibility</p>
                {renderSegment(
                  config.visibility,
                  [
                    { value: 'private', label: 'Private (recommended)' },
                    { value: 'public', label: 'Public' },
                  ],
                  (visibility) => onChange({ visibility }),
                  'Repository visibility',
                )}
              </div>
              <div>
                <p className={LABEL_CLASS}>Glue repository license</p>
                {renderSegment(
                  config.license,
                  [
                    { value: 'MIT', label: 'MIT' },
                    { value: 'Apache-2.0', label: 'Apache-2.0' },
                  ],
                  (license) => onChange({ license }),
                  'Repository license',
                )}
              </div>
            </div>

            <div>
              <p className={LABEL_CLASS}>Upstream integration strategy</p>
              {renderSegment<IntegrationStrategy>(
                config.integration,
                [
                  { value: 'submodules-and-containers', label: 'Submodules + Containers' },
                  { value: 'submodules-only', label: 'Submodules (Build source)' },
                  { value: 'containers-only', label: 'Containers + CLI only' },
                ],
                (integration) => onChange({ integration }),
                'Upstream integration strategy',
              )}
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Submodules + Containers pins all three repos under <code className="text-[11px]">vendor/</code> with{' '}
                <code className="text-[11px]">shallow = true</code> while pulling prebuilt images for faster startups.
              </p>
            </div>
          </section>

          {/* 02. Free AI Model & llama.cpp */}
          <section className="space-y-5 p-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                02. Free AI Model &amp; llama.cpp
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Weights stream directly from Hugging Face via <code className="text-[11px]">llama-server -hf</code>.
              </p>
            </div>

            <div>
              <label htmlFor="cfg-model" className={LABEL_CLASS}>
                Open-weight coding model (GGUF)
              </label>
              <select
                id="cfg-model"
                value={config.modelId}
                onChange={(e) => {
                  const id = e.target.value;
                  const preset = MODEL_PRESETS.find((m) => m.id === id);
                  onChange(
                    preset
                      ? { modelId: id, contextSize: preset.recommendedCtx }
                      : { modelId: id },
                  );
                }}
                className={INPUT_CLASS}
              >
                {MODEL_PRESETS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} — {m.paramsLabel} · {m.quant} ({m.weightsGb} GB)
                  </option>
                ))}
                <option value="custom">Custom Hugging Face GGUF repository...</option>
              </select>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {model.summary} · Repo: <code className="text-[11px]">{model.hfRepo}</code>
              </p>
            </div>

            {config.modelId === 'custom' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label htmlFor="cfg-custom-alias" className={LABEL_CLASS}>
                    Model alias
                  </label>
                  <input
                    id="cfg-custom-alias"
                    type="text"
                    value={config.customModelAlias}
                    onChange={(e) => onChange({ customModelAlias: e.target.value })}
                    className={INPUT_CLASS}
                    placeholder="my-coder"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label htmlFor="cfg-custom-hf" className={LABEL_CLASS}>
                    Hugging Face repo:quant
                  </label>
                  <input
                    id="cfg-custom-hf"
                    type="text"
                    value={config.customHfRepo}
                    onChange={(e) => onChange({ customHfRepo: e.target.value })}
                    className={INPUT_CLASS}
                    placeholder="org/repo-GGUF:Q4_K_M"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-custom-gb" className={LABEL_CLASS}>
                    Weight size (GB)
                  </label>
                  <input
                    id="cfg-custom-gb"
                    type="number"
                    min={0.5}
                    max={120}
                    step={0.1}
                    value={config.customWeightsGb}
                    onChange={(e) => onChange({ customWeightsGb: Number(e.target.value) })}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <label htmlFor="cfg-ctx" className={LABEL_CLASS}>
                  Context window
                </label>
                <select
                  id="cfg-ctx"
                  value={config.contextSize}
                  onChange={(e) => onChange({ contextSize: Number(e.target.value) })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                >
                  <option value={8192}>8,192</option>
                  <option value={16384}>16,384</option>
                  <option value={32768}>32,768</option>
                  <option value={65536}>65,536</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-kv" className={LABEL_CLASS}>
                  KV cache quant
                </label>
                <select
                  id="cfg-kv"
                  value={config.kvCacheQuant}
                  onChange={(e) => onChange({ kvCacheQuant: e.target.value as KvCacheQuant })}
                  className={`${INPUT_CLASS} font-mono`}
                >
                  <option value="f16">f16 (default)</option>
                  <option value="q8_0">q8_0 (~47% less)</option>
                  <option value="q4_0">q4_0 (~72% less)</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-ngl" className={LABEL_CLASS}>
                  GPU layers (-ngl)
                </label>
                <input
                  id="cfg-ngl"
                  type="number"
                  min={0}
                  max={999}
                  value={config.gpuLayers}
                  onChange={(e) => onChange({ gpuLayers: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="cfg-port" className={LABEL_CLASS}>
                  Server port
                </label>
                <input
                  id="cfg-port"
                  type="number"
                  min={1024}
                  max={65535}
                  value={config.llamaPort}
                  onChange={(e) => onChange({ llamaPort: Math.min(65535, Math.max(1024, Number(e.target.value) || 8080)) })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <p className={LABEL_CLASS}>FlashAttention (-fa)</p>
                {renderSegment<FlashAttnMode>(
                  config.flashAttn,
                  [
                    { value: 'auto', label: 'auto' },
                    { value: 'on', label: 'on' },
                    { value: 'off', label: 'off' },
                  ],
                  (flashAttn) => onChange({ flashAttn }),
                  'FlashAttention mode',
                )}
              </div>
              <div>
                <label htmlFor="cfg-backend" className={LABEL_CLASS}>
                  Acceleration backend
                </label>
                <select
                  id="cfg-backend"
                  value={config.backend}
                  onChange={(e) => onChange({ backend: e.target.value as GpuBackend })}
                  className={INPUT_CLASS}
                >
                  <option value="cuda">NVIDIA CUDA</option>
                  <option value="vulkan">Vulkan (AMD / Intel / NVIDIA)</option>
                  <option value="rocm">AMD ROCm</option>
                  <option value="cpu">CPU only</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-parallel" className={LABEL_CLASS}>
                  Parallel slots
                </label>
                <select
                  id="cfg-parallel"
                  value={config.parallelSlots}
                  onChange={(e) => onChange({ parallelSlots: Number(e.target.value) })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                >
                  <option value={1}>1 (lowest VRAM)</option>
                  <option value={2}>2</option>
                  <option value={4}>4</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1 text-sm">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={config.enableJinja}
                  onChange={(e) => onChange({ enableJinja: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                />
                <span>Enable Jinja templates (--jinja) for OpenHands tool calling</span>
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={config.requireApiKey}
                  onChange={(e) => onChange({ requireApiKey: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                />
                <span>Require API key authentication (auto-generated if unset)</span>
              </label>
            </div>
          </section>

          {/* 03. Third-Party GPU Runner & CML */}
          <section className="space-y-5 p-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                03. Third-Party GPU Runner &amp; CML
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Choose a zero-cost notebook/workspace registered via <code className="text-[11px]">cml runner launch</code> or a cloud spot instance.
              </p>
            </div>

            <div>
              <label htmlFor="cfg-runner" className={LABEL_CLASS}>
                Primary GPU runner target
              </label>
              <select
                id="cfg-runner"
                value={config.runnerId}
                onChange={(e) => onSelectRunner(e.target.value as RunnerId)}
                className={INPUT_CLASS}
              >
                {RUNNER_PROFILES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} — {r.gpuModel} ({r.vramGb} GB) · {r.costLabel}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{runner.caveats}</p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="cfg-label" className={LABEL_CLASS}>
                  CML runner label
                </label>
                <input
                  id="cfg-label"
                  type="text"
                  value={config.runnerLabel}
                  onChange={(e) => onChange({ runnerLabel: e.target.value })}
                  className={`${INPUT_CLASS} font-mono`}
                  placeholder="cml-gpu"
                />
              </div>
              <div>
                <label htmlFor="cfg-idle" className={LABEL_CLASS}>
                  Idle timeout (seconds)
                </label>
                <input
                  id="cfg-idle"
                  type="number"
                  min={60}
                  max={43200}
                  value={config.idleTimeoutSec}
                  onChange={(e) => onChange({ idleTimeoutSec: Math.max(60, Number(e.target.value) || 1800) })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <p className={LABEL_CLASS}>Runner lifecycle</p>
                {renderSegment(
                  config.ephemeralRunner ? 'single' : 'persistent',
                  [
                    { value: 'single', label: 'Single job (--single)' },
                    { value: 'persistent', label: 'Multi-job' },
                  ],
                  (v) => onChange({ ephemeralRunner: v === 'single' }),
                  'Runner lifecycle',
                )}
              </div>
            </div>

            {runner.cloudProvider && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="cfg-region" className={LABEL_CLASS}>
                    Cloud region / namespace
                  </label>
                  <input
                    id="cfg-region"
                    type="text"
                    value={config.cloudRegion}
                    onChange={(e) => onChange({ cloudRegion: e.target.value })}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-hdd" className={LABEL_CLASS}>
                    Disk size (GB)
                  </label>
                  <input
                    id="cfg-hdd"
                    type="number"
                    min={30}
                    max={500}
                    value={config.cloudHddGb}
                    onChange={(e) => onChange({ cloudHddGb: Math.max(30, Number(e.target.value) || 80) })}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={config.cloudSpot}
                      onChange={(e) => onChange({ cloudSpot: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                    />
                    <span>Request spot / preemptible</span>
                  </label>
                </div>
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={config.includeAllNotebooks}
                onChange={(e) => onChange({ includeAllNotebooks: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
              />
              <span>Include both Google Colab and Kaggle notebooks so you can switch free GPUs anytime</span>
            </label>
          </section>

          {/* 04. OpenHands Agent & Workflows */}
          <section className="space-y-5 p-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                04. OpenHands Agent &amp; Workflows
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Controls how OpenHands connects to llama-server and how GitHub Actions invokes it.
              </p>
            </div>

            <div>
              <p className={LABEL_CLASS}>Execution topology</p>
              {renderSegment<ExecutionTopology>(
                config.topology,
                [
                  { value: 'hybrid', label: 'Hybrid (All modes)' },
                  { value: 'headless-ci', label: 'Headless CI' },
                  { value: 'split-tunnel', label: 'Split Tunnel' },
                  { value: 'local-docker', label: 'Full Docker' },
                ],
                (topology) => onChange({ topology }),
                'Execution topology',
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="cfg-tunnel" className={LABEL_CLASS}>
                  Remote tunnel provider
                </label>
                <select
                  id="cfg-tunnel"
                  value={config.tunnelProvider}
                  onChange={(e) => onChange({ tunnelProvider: e.target.value as TunnelProvider })}
                  className={INPUT_CLASS}
                >
                  <option value="cloudflare">Cloudflare Tunnel (free)</option>
                  <option value="tailscale">Tailscale (private tailnet)</option>
                  <option value="none">None (localhost / LAN)</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-oh-port" className={LABEL_CLASS}>
                  OpenHands Web UI port
                </label>
                <input
                  id="cfg-oh-port"
                  type="number"
                  min={1024}
                  max={65535}
                  value={config.openhandsPort}
                  onChange={(e) => onChange({ openhandsPort: Math.min(65535, Math.max(1024, Number(e.target.value) || 3000)) })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="cfg-iter" className={LABEL_CLASS}>
                  Max agent iterations
                </label>
                <input
                  id="cfg-iter"
                  type="number"
                  min={5}
                  max={100}
                  value={config.maxIterations}
                  onChange={(e) => onChange({ maxIterations: Math.min(100, Math.max(5, Number(e.target.value) || 25)) })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="cfg-oh-img" className={LABEL_CLASS}>
                  OpenHands container image
                </label>
                <input
                  id="cfg-oh-img"
                  type="text"
                  value={config.openhandsImage}
                  onChange={(e) => onChange({ openhandsImage: e.target.value })}
                  className={`${INPUT_CLASS} font-mono text-xs`}
                />
              </div>
              <div>
                <label htmlFor="cfg-oh-rt" className={LABEL_CLASS}>
                  OpenHands runtime image
                </label>
                <input
                  id="cfg-oh-rt"
                  type="text"
                  value={config.openhandsRuntimeImage}
                  onChange={(e) => onChange({ openhandsRuntimeImage: e.target.value })}
                  className={`${INPUT_CLASS} font-mono text-xs`}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-1 text-sm">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={config.triggerIssueComment}
                  onChange={(e) => onChange({ triggerIssueComment: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                />
                <span>Allow <code className="text-xs">/openhands &lt;task&gt;</code> issue comment trigger (maintainers only)</span>
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={config.triggerLabel}
                  onChange={(e) => onChange({ triggerLabel: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                />
                <span>Allow <code className="text-xs">openhands</code> issue label trigger (maintainers only)</span>
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={config.autoCreatePr}
                  onChange={(e) => onChange({ autoCreatePr: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                />
                <span>Automatically commit agent edits to a new branch and open a Pull Request</span>
              </label>
            </div>
          </section>
        </div>

        {/* Right: Sticky VRAM & Validation */}
        <aside className="space-y-6 lg:sticky lg:top-20 lg:col-span-4">
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              VRAM Estimate
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {runner.shortName} · {config.contextSize.toLocaleString()} ctx · {config.kvCacheQuant} KV
            </p>
            <div className="mt-4">
              <VramMeter vram={vram} />
            </div>
            {vram.weightsOffloadedCpuGb > 0 && (
              <p className="mt-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {vram.weightsOffloadedCpuGb.toFixed(1)} GB of weights remain in system RAM ({runner.systemRamGb} GB host RAM).
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Compatibility Checks
              </h2>
              <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {conflicts} conflict · {warnings} warning
              </span>
            </div>

            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {checks.map((check) => {
                const labelText =
                  check.severity === 'conflict'
                    ? 'Conflict'
                    : check.severity === 'warning'
                      ? 'Warning'
                      : 'Pass';
                const labelColor =
                  check.severity === 'conflict'
                    ? 'text-red-600 dark:text-red-400'
                    : check.severity === 'warning'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400';

                return (
                  <li key={check.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {check.title}
                      </p>
                      <span className={`text-xs font-medium shrink-0 ${labelColor}`}>
                        {labelText}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {check.detail}
                    </p>
                    {check.fixPatch && check.fixLabel && (
                      <button
                        type="button"
                        onClick={() => onChange(check.fixPatch!)}
                        className="mt-2 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                      >
                        {check.fixLabel}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
