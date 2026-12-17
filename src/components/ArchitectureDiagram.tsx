import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { getModel, getRunner } from '../repo/catalog';
import { sanitizeSlug } from '../repo/validator';
import type { StackConfig } from '../repo/types';

type NodeId = 'github' | 'cml' | 'llama' | 'openhands-cli' | 'tunnel' | 'openhands-ui';

interface NodeMeta {
  id: NodeId;
  title: string;
  subtitle: string;
  upstream?: { label: string; url: string };
  summary: string;
  files: string[];
}

interface ArchitectureDiagramProps {
  config: StackConfig;
  onOpenFile: (path: string) => void;
}

export function ArchitectureDiagram({ config, onOpenFile }: ArchitectureDiagramProps) {
  const [active, setActive] = useState<NodeId>('llama');
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  const repoSlug = `${sanitizeSlug(config.owner, 'your-username')}/${sanitizeSlug(config.repoName, 'openhands-free-gpu')}`;
  const label = sanitizeSlug(config.runnerLabel, 'cml-gpu');

  const showTunnel = config.topology === 'hybrid' || config.topology === 'split-tunnel';
  const showHeadless = config.topology === 'hybrid' || config.topology === 'headless-ci';

  const nodes: Record<NodeId, NodeMeta> = {
    github: {
      id: 'github',
      title: 'GitHub Repository',
      subtitle: repoSlug,
      summary:
        'Single unified repository holding workflows, scripts, Dockerfiles, notebooks, and optional shallow submodules. Triggers runs on manual dispatch or maintainer-only issue comments, never pushing straight to the default branch.',
      files: ['.github/workflows/openhands-cml-agent.yml', '.gitmodules', 'README.md', 'SECURITY.md'],
    },
    cml: {
      id: 'cml',
      title: 'CML GPU Runner',
      subtitle: `${runner.shortName} · [${label}]`,
      upstream: { label: 'iterative/cml (cml.dev)', url: 'https://cml.dev/' },
      summary: runner.cloudProvider
        ? `Provisions a temporary ${runner.instanceType} instance via cml runner launch --cloud=${runner.cloudProvider}${config.cloudSpot ? ' --cloud-spot' : ''}, then tears it down after idle timeout (${config.idleTimeoutSec}s).`
        : `Runs cml runner launch without --cloud inside ${runner.name}, turning its ${runner.gpuModel} (${runner.vramGb} GB VRAM) into an ephemeral self-hosted GitHub Actions runner.`,
      files: [
        'scripts/launch-cml-runner.sh',
        ...(runner.cloudProvider ? ['.github/workflows/cml-gpu-provision.yml'] : []),
        ...(config.runnerId === 'colab-t4' ? ['notebooks/colab_cml_runner.ipynb'] : []),
        ...(config.runnerId.startsWith('kaggle') ? ['notebooks/kaggle_cml_runner.ipynb'] : []),
        'docker/Dockerfile.cml-runner',
      ],
    },
    llama: {
      id: 'llama',
      title: 'llama.cpp Server',
      subtitle: `openai/${model.alias} · :${config.llamaPort}`,
      upstream: { label: 'ggml-org/llama.cpp', url: 'https://github.com/ggml-org/llama.cpp' },
      summary: `Streams free open-weight GGUF weights (${model.hfRepo}) directly from Hugging Face and serves an OpenAI-compatible /v1 API with context ${config.contextSize.toLocaleString()}, KV cache ${config.kvCacheQuant}, and ${config.enableJinja ? 'Jinja tool-calling enabled' : 'Jinja disabled'}.`,
      files: ['scripts/start-llama-server.sh', 'scripts/install-llama-native.sh', 'docker/Dockerfile.llama', 'config/llama-models.json'],
    },
    'openhands-cli': {
      id: 'openhands-cli',
      title: 'OpenHands Headless Agent',
      subtitle: `CodeActAgent · max ${config.maxIterations} steps`,
      upstream: { label: 'OpenHands/OpenHands', url: 'https://github.com/OpenHands/OpenHands' },
      summary:
        'Installed via uv (Python 3.12) so it runs cleanly on Docker-less free notebooks. Reads the task from GitHub Actions, executes edits against localhost llama-server, writes cml-report.md, and opens a Pull Request on a separate branch.',
      files: ['scripts/run-agent-task.sh', 'config/openhands.toml', '.github/workflows/openhands-cml-agent.yml'],
    },
    tunnel: {
      id: 'tunnel',
      title: 'Authenticated Tunnel',
      subtitle: config.tunnelProvider === 'cloudflare' ? 'Cloudflare Quick Tunnel' : config.tunnelProvider === 'tailscale' ? 'Tailscale tailnet' : 'Direct / localhost',
      summary:
        config.tunnelProvider === 'none'
          ? 'No external tunnel configured. Connect OpenHands directly over localhost or your private LAN.'
          : 'Exposes the remote GPU llama-server over HTTPS or a private tailnet so your local OpenHands Web UI can use the free GPU. Refuses to open unless LLAMA_API_KEY is set.',
      files: ['scripts/start-tunnel.sh', 'SECURITY.md'],
    },
    'openhands-ui': {
      id: 'openhands-ui',
      title: 'OpenHands Web UI',
      subtitle: `Docker · :${config.openhandsPort}`,
      upstream: { label: 'OpenHands/OpenHands', url: 'https://github.com/OpenHands/OpenHands' },
      summary:
        'Full browser interface and Docker sandbox runtime running on your laptop or Linux GPU host. Points LLM_BASE_URL to either the local Compose llama-server or the tunneled remote runner endpoint.',
      files: ['scripts/start-openhands.sh', 'docker-compose.yml', 'config/openhands.toml'],
    },
  };

  const current = nodes[active];

  function boxClasses(id: NodeId, muted = false) {
    if (active === id) {
      return 'fill-blue-50 stroke-blue-600 dark:fill-blue-950/50 dark:stroke-blue-400';
    }
    if (muted) {
      return 'fill-slate-100 stroke-slate-300 dark:fill-slate-900/60 dark:stroke-slate-700';
    }
    return 'fill-white stroke-slate-300 hover:stroke-slate-500 dark:fill-slate-900 dark:stroke-slate-700 dark:hover:stroke-slate-500';
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Unified Stack Topology
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any component to inspect its files
          </span>
        </div>

        <svg
          viewBox="0 0 760 290"
          className="h-auto w-full min-w-[620px]"
          role="group"
          aria-label="Interactive architecture diagram connecting GitHub, CML, llama.cpp, and OpenHands"
        >
          <defs>
            <marker
              id="arrow-slate"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-slate-400 dark:fill-slate-500" />
            </marker>
          </defs>

          {/* Outer third-party GPU runner boundary */}
          <rect
            x="215"
            y="18"
            width="315"
            height="252"
            rx="8"
            strokeDasharray="5 4"
            strokeWidth="1.25"
            className="fill-slate-50/70 stroke-slate-300 dark:fill-slate-950/60 dark:stroke-slate-700"
          />
          <text x="230" y="38" className="fill-slate-500 text-[11px] font-medium dark:fill-slate-400">
            Third-party GPU host · {runner.gpuModel} ({runner.vramGb} GB)
          </text>

          {/* Connectors */}
          <line x1="168" y1="88" x2="232" y2="88" strokeWidth="1.5" className="stroke-slate-400 dark:stroke-slate-500" markerEnd="url(#arrow-slate)" />
          <line x1="372" y1="116" x2="372" y2="140" strokeWidth="1.5" className="stroke-slate-400 dark:stroke-slate-500" markerEnd="url(#arrow-slate)" />
          <line x1="372" y1="194" x2="372" y2="210" strokeWidth="1.5" className="stroke-slate-400 dark:stroke-slate-500" markerEnd="url(#arrow-slate)" />
          {/* Return PR / CML report arrow */}
          <path
            d="M 236 236 L 96 236 L 96 122"
            fill="none"
            strokeWidth="1.5"
            strokeDasharray="4 3"
            className="stroke-slate-400 dark:stroke-slate-500"
            markerEnd="url(#arrow-slate)"
          />
          <text x="108" y="228" className="fill-slate-500 text-[10px] dark:fill-slate-400">
            PR + CML report
          </text>

          {/* Tunnel -> Local UI */}
          <line
            x1="508"
            y1="167"
            x2="564"
            y2="167"
            strokeWidth="1.5"
            className={showTunnel ? 'stroke-slate-400 dark:stroke-slate-500' : 'stroke-slate-300 opacity-50 dark:stroke-slate-700'}
            markerEnd="url(#arrow-slate)"
          />
          <line
            x1="652"
            y1="140"
            x2="652"
            y2="118"
            strokeWidth="1.5"
            className="stroke-slate-400 dark:stroke-slate-500"
            markerEnd="url(#arrow-slate)"
            markerStart="url(#arrow-slate)"
          />

          {/* Node: GitHub */}
          <g
            role="button"
            tabIndex={0}
            aria-pressed={active === 'github'}
            onClick={() => setActive('github')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActive('github')}
            className="cursor-pointer outline-none"
          >
            <rect x="20" y="58" width="148" height="60" rx="6" strokeWidth="1.5" className={boxClasses('github')} />
            <text x="34" y="83" className="fill-slate-900 text-[13px] font-semibold dark:fill-slate-100">
              GitHub Repo
            </text>
            <text x="34" y="101" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
              dispatch · /openhands
            </text>
          </g>

          {/* Node: CML Runner */}
          <g
            role="button"
            tabIndex={0}
            aria-pressed={active === 'cml'}
            onClick={() => setActive('cml')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActive('cml')}
            className="cursor-pointer outline-none"
          >
            <rect x="236" y="58" width="272" height="58" rx="6" strokeWidth="1.5" className={boxClasses('cml')} />
            <text x="252" y="82" className="fill-slate-900 text-[13px] font-semibold dark:fill-slate-100">
              CML Runner ({runner.shortName})
            </text>
            <text x="252" y="100" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
              runs-on: [self-hosted, {label}]
            </text>
          </g>

          {/* Node: llama.cpp */}
          <g
            role="button"
            tabIndex={0}
            aria-pressed={active === 'llama'}
            onClick={() => setActive('llama')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActive('llama')}
            className="cursor-pointer outline-none"
          >
            <rect x="236" y="140" width="272" height="54" rx="6" strokeWidth="1.5" className={boxClasses('llama')} />
            <text x="252" y="163" className="fill-slate-900 text-[13px] font-semibold dark:fill-slate-100">
              llama-server (llama.cpp)
            </text>
            <text x="252" y="180" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
              /v1 · {model.alias} · :{config.llamaPort}
            </text>
          </g>

          {/* Node: OpenHands CLI */}
          <g
            role="button"
            tabIndex={0}
            aria-pressed={active === 'openhands-cli'}
            onClick={() => setActive('openhands-cli')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActive('openhands-cli')}
            className="cursor-pointer outline-none"
          >
            <rect
              x="236"
              y="210"
              width="272"
              height="48"
              rx="6"
              strokeWidth="1.5"
              className={boxClasses('openhands-cli', !showHeadless)}
            />
            <text x="252" y="231" className="fill-slate-900 text-[12px] font-semibold dark:fill-slate-100">
              OpenHands Headless CLI {!showHeadless ? '(optional)' : ''}
            </text>
            <text x="252" y="247" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
              openhands --headless --always-approve
            </text>
          </g>

          {/* Node: Tunnel */}
          <g
            role="button"
            tabIndex={0}
            aria-pressed={active === 'tunnel'}
            onClick={() => setActive('tunnel')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActive('tunnel')}
            className="cursor-pointer outline-none"
          >
            <rect
              x="564"
              y="140"
              width="176"
              height="54"
              rx="6"
              strokeWidth="1.5"
              className={boxClasses('tunnel', !showTunnel)}
            />
            <text x="578" y="163" className="fill-slate-900 text-[12px] font-semibold dark:fill-slate-100">
              {config.tunnelProvider === 'tailscale'
                ? 'Tailscale Tailnet'
                : config.tunnelProvider === 'none'
                  ? 'Local / Direct'
                  : 'Cloudflare Tunnel'}
            </text>
            <text x="578" y="180" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
              {config.requireApiKey ? 'Bearer LLAMA_API_KEY' : 'No API key set'}
            </text>
          </g>

          {/* Node: OpenHands Web UI */}
          <g
            role="button"
            tabIndex={0}
            aria-pressed={active === 'openhands-ui'}
            onClick={() => setActive('openhands-ui')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActive('openhands-ui')}
            className="cursor-pointer outline-none"
          >
            <rect x="564" y="58" width="176" height="60" rx="6" strokeWidth="1.5" className={boxClasses('openhands-ui')} />
            <text x="578" y="82" className="fill-slate-900 text-[13px] font-semibold dark:fill-slate-100">
              OpenHands Web UI
            </text>
            <text x="578" y="100" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
              Docker · localhost:{config.openhandsPort}
            </text>
          </g>
        </svg>
      </div>

      {/* Selected node details */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{current.subtitle}</p>
          <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
            {current.title}
          </h3>
          {current.upstream && (
            <a
              href={current.upstream.url}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
            >
              <span>{current.upstream.label}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {current.summary}
          </p>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Generated files for this node
          </p>
          <ul className="mt-2 space-y-1">
            {current.files.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => onOpenFile(path)}
                  className="w-full truncate rounded px-2 py-1 text-left font-mono text-xs text-slate-700 transition-colors hover:bg-slate-100 hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-300"
                >
                  {path}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
