import { Download, FileTerminal } from 'lucide-react';
import { useState } from 'react';
import { getModel, getRunner } from '../repo/catalog';
import { getRequiredSecrets, sanitizeSlug, validateConfig } from '../repo/validator';
import type { GeneratedFile, StackConfig } from '../repo/types';
import { CopyButton } from './CopyButton';

interface ExportViewProps {
  config: StackConfig;
  files: GeneratedFile[];
  overrideCount: number;
  onDownloadZip: () => void;
  onDownloadScript: () => void;
  onOpenFile: (path: string) => void;
  onOpenConfigure: () => void;
  isExporting: boolean;
}

interface ProbeResult {
  status: 'idle' | 'loading' | 'ok' | 'error';
  message: string;
  models?: string[];
}

export function ExportView({
  config,
  files,
  overrideCount,
  onDownloadZip,
  onDownloadScript,
  onOpenFile,
  onOpenConfigure,
  isExporting,
}: ExportViewProps) {
  const [pushMethod, setPushMethod] = useState<'gh' | 'git'>('gh');
  const [probeUrl, setProbeUrl] = useState(`http://127.0.0.1:${config.llamaPort}`);
  const [probeKey, setProbeKey] = useState('');
  const [probe, setProbe] = useState<ProbeResult>({ status: 'idle', message: '' });

  const owner = sanitizeSlug(config.owner, 'your-username');
  const repo = sanitizeSlug(config.repoName, 'openhands-free-gpu');
  const branch = config.defaultBranch.trim() || 'main';
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  const secrets = getRequiredSecrets(config);
  const checks = validateConfig(config);
  const issues = checks.filter((c) => c.severity !== 'pass');

  const submoduleLine =
    config.integration !== 'containers-only' ? `./scripts/bootstrap-submodules.sh\n` : '';

  const pushCommands =
    pushMethod === 'gh'
      ? `unzip ${repo}.zip && cd ${repo}
git init -b ${branch}
chmod +x scripts/*.sh
${submoduleLine}git add .
git commit -m "Initial unified OpenHands + llama.cpp + CML stack"
gh repo create ${owner}/${repo} --${config.visibility} --source=. --remote=origin --push`
      : `unzip ${repo}.zip && cd ${repo}
git init -b ${branch}
chmod +x scripts/*.sh
${submoduleLine}git add .
git commit -m "Initial unified OpenHands + llama.cpp + CML stack"
git remote add origin https://github.com/${owner}/${repo}.git
git push -u origin ${branch}`;

  const ghSecretsSnippet = secrets
    .map((s) => `gh secret set ${s.name} --repo ${owner}/${repo}`)
    .join('\n');

  const dispatchCommand = `gh workflow run openhands-cml-agent.yml \\
  --repo ${owner}/${repo} \\
  -f mode=${config.topology === 'split-tunnel' ? 'serve-tunnel' : 'headless-agent'} \\
  -f task="Inspect the codebase, fix any lint issues, and summarize changes"`;

  const localUiCommand = `LLAMA_API_KEY="<your-key>" ./scripts/start-openhands.sh \\
  --base-url "https://<your-tunnel-host>.trycloudflare.com/v1" \\
  --model "${model.alias}"`;

  async function runEndpointProbe(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = probeUrl.trim().replace(/\/+$/, '').replace(/\/v1$/, '');
    if (!cleaned.startsWith('http://') && !cleaned.startsWith('https://')) {
      setProbe({ status: 'error', message: 'Enter a valid http:// or https:// base URL.' });
      return;
    }

    setProbe({ status: 'loading', message: 'Checking /health and /v1/models...' });
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);

    try {
      const healthRes = await fetch(`${cleaned}/health`, { signal: controller.signal });
      if (!healthRes.ok) {
        setProbe({ status: 'error', message: `/health returned HTTP ${healthRes.status}.` });
        return;
      }

      const headers: Record<string, string> = {};
      if (probeKey.trim()) headers.Authorization = `Bearer ${probeKey.trim()}`;
      const modelsRes = await fetch(`${cleaned}/v1/models`, { headers, signal: controller.signal });

      if (modelsRes.status === 401 || modelsRes.status === 403) {
        setProbe({
          status: 'ok',
          message: '/health responded 200 OK; /v1/models requires your LLAMA_API_KEY (authentication is active).',
        });
        return;
      }

      if (!modelsRes.ok) {
        setProbe({
          status: 'error',
          message: `/health succeeded, but /v1/models returned HTTP ${modelsRes.status}.`,
        });
        return;
      }

      const body = (await modelsRes.json()) as { data?: { id?: string }[] };
      const ids = (body.data ?? []).map((item) => item.id).filter((x): x is string => Boolean(x));
      setProbe({
        status: 'ok',
        message: `Connected cleanly. ${ids.length} model${ids.length === 1 ? '' : 's'} reported.`,
        models: ids,
      });
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Request timed out after 8 seconds.'
          : 'Could not reach endpoint from this browser (check that the server is running and allows CORS, or test with ./scripts/healthcheck.sh).';
      setProbe({ status: 'error', message: msg });
    } finally {
      window.clearTimeout(timer);
    }
  }

  return (
    <div className="space-y-8">
      <header className="border-b border-slate-200 pb-5 dark:border-slate-800">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Setup &amp; Export
        </h1>
        <p className="mt-1 text-sm text-slate-600 tabular-nums dark:text-slate-300">
          {owner}/{repo} · {files.length} files
          {overrideCount > 0 ? ` · includes ${overrideCount} custom edit${overrideCount > 1 ? 's' : ''}` : ''}
        </p>
      </header>

      {issues.length > 0 && (
        <section className="rounded-lg border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800/70 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              {issues.length} configuration notice{issues.length > 1 ? 's' : ''} before exporting
            </p>
            <button
              type="button"
              onClick={onOpenConfigure}
              className="text-xs font-medium text-amber-900 underline dark:text-amber-200"
            >
              Open configurator
            </button>
          </div>
          <ul className="mt-2 space-y-1 text-xs text-amber-900/90 dark:text-amber-200/90">
            {issues.map((item) => (
              <li key={item.id}>
                <span className="font-semibold">
                  {item.severity === 'conflict' ? 'Conflict' : 'Warning'}:
                </span>{' '}
                {item.title} — {item.detail}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 01. Download */}
      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          01. Download Unified Repository
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Both formats include all dotfiles (<code className="text-xs">.github/</code>,{' '}
          <code className="text-xs">.gitignore</code>,{' '}
          <code className="text-xs">.env.example</code>
          {config.integration !== 'containers-only' ? ', .gitmodules' : ''}) and preserve executable{' '}
          <code className="text-xs">0755</code> permissions on shell scripts.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={isExporting}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{isExporting ? 'Building archive...' : `Download ${repo}.zip`}</span>
          </button>

          <button
            type="button"
            onClick={onDownloadScript}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <FileTerminal className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <span>Download create-{repo}.sh</span>
          </button>
        </div>
      </section>

      {/* 02. Push to GitHub */}
      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            02. Initialize &amp; Push to GitHub
          </h2>
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setPushMethod('gh')}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  pushMethod === 'gh'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                GitHub CLI (gh)
              </button>
              <button
                type="button"
                onClick={() => setPushMethod('git')}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  pushMethod === 'git'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Plain git
              </button>
            </div>
            <CopyButton text={pushCommands} label="Copy commands" />
          </div>
        </div>
        <pre className="code-scroll overflow-x-auto rounded-md bg-[#0d1117] p-4 font-mono text-xs leading-6 text-slate-200">
          <code>{pushCommands}</code>
        </pre>
      </section>

      {/* 03. Required Secrets */}
      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              03. Configure Secrets ({runner.shortName})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Add under GitHub Settings → Secrets and variables → Actions (and inside Colab/Kaggle Secrets for notebook runners).
            </p>
          </div>
          <CopyButton text={ghSecretsSnippet} label="Copy gh secret set" />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-4">Secret name</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">Scope &amp; purpose</th>
                <th className="py-2.5 text-right">Copy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {secrets.map((s) => (
                <tr key={s.name} className="align-top">
                  <td className="py-3 pr-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {s.name}
                    <p className="mt-0.5 font-sans text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      {s.usedBy}
                    </p>
                  </td>
                  <td
                    className={`py-3 pr-4 font-medium ${
                      s.required
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {s.required ? 'Required' : 'Optional'}
                  </td>
                  <td className="py-3 pr-4 leading-relaxed text-slate-600 dark:text-slate-300">
                    <p>{s.purpose}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Scope: {s.scope}</p>
                  </td>
                  <td className="py-3 text-right">
                    <CopyButton text={s.name} label="Copy name" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 04 & 05. Start runner & Trigger OpenHands */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            04. Launch {runner.shortName}
          </h2>
          {config.runnerId === 'colab-t4' ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <li>
                Open{' '}
                <button
                  type="button"
                  onClick={() => onOpenFile('notebooks/colab_cml_runner.ipynb')}
                  className="font-mono text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  notebooks/colab_cml_runner.ipynb
                </button>{' '}
                in Google Colab and switch runtime type to T4 GPU.
              </li>
              <li>Add <code className="text-xs">CML_REPO_TOKEN</code> in Colab Secrets.</li>
              <li>Run cells 1–3, then Cell 4A (CML runner) or Cell 4B (tunneled llama-server).</li>
            </ol>
          ) : config.runnerId.startsWith('kaggle') ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <li>
                Upload{' '}
                <button
                  type="button"
                  onClick={() => onOpenFile('notebooks/kaggle_cml_runner.ipynb')}
                  className="font-mono text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  notebooks/kaggle_cml_runner.ipynb
                </button>{' '}
                to Kaggle and choose <strong>{runner.instanceType}</strong> + Internet On.
              </li>
              <li>Store <code className="text-xs">CML_REPO_TOKEN</code> in Add-ons → Secrets.</li>
              <li>Run cells 1–3, then Cell 4A (CML runner) or Cell 4B (tunneled llama-server).</li>
            </ol>
          ) : config.runnerId === 'lightning-t4' ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <li>Open a GPU Studio on Lightning AI and clone your repository.</li>
              <li>
                Run <code className="text-xs">./scripts/runners/lightning-setup.sh</code>.
              </li>
              <li>
                Export <code className="text-xs">REPO_TOKEN</code> and run{' '}
                <code className="text-xs">./scripts/launch-cml-runner.sh</code>.
              </li>
            </ol>
          ) : runner.cloudProvider ? (
            <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <p>Provision a temporary spot GPU instance via the CML workflow:</p>
              <pre className="code-scroll overflow-x-auto rounded-md bg-[#0d1117] p-3 font-mono text-xs text-slate-200">
                <code>{`gh workflow run cml-gpu-provision.yml --repo ${owner}/${repo}`}</code>
              </pre>
            </div>
          ) : (
            <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <p>Start llama-server and OpenHands together on your Docker GPU host:</p>
              <pre className="code-scroll overflow-x-auto rounded-md bg-[#0d1117] p-3 font-mono text-xs text-slate-200">
                <code>{`make env && make up`}</code>
              </pre>
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              05. Trigger OpenHands
            </h2>
            <CopyButton text={dispatchCommand} label="Copy" />
          </div>
          <pre className="code-scroll overflow-x-auto rounded-md bg-[#0d1117] p-3 font-mono text-xs leading-5 text-slate-200">
            <code>{dispatchCommand}</code>
          </pre>
          <div className="flex items-center justify-between gap-2 pt-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Or connect a local OpenHands Web UI to a remote tunnel:
            </p>
            <CopyButton text={localUiCommand} label="Copy" />
          </div>
          <pre className="code-scroll overflow-x-auto rounded-md bg-[#0d1117] p-3 font-mono text-xs leading-5 text-slate-200">
            <code>{localUiCommand}</code>
          </pre>
        </section>
      </div>

      {/* Live llama-server endpoint verifier */}
      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Verify a Running llama-server Endpoint
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Once your notebook or host is live, check <code className="text-[11px]">/health</code> and{' '}
            <code className="text-[11px]">/v1/models</code> directly from your browser. Keys are sent only to the URL you enter and are never saved.
          </p>
        </div>

        <form onSubmit={runEndpointProbe} className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
          <div className="sm:col-span-6">
            <label htmlFor="probe-url" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Base URL
            </label>
            <input
              id="probe-url"
              type="url"
              value={probeUrl}
              onChange={(e) => setProbeUrl(e.target.value)}
              placeholder="https://example.trycloudflare.com"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="probe-key" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Bearer API key (optional)
            </label>
            <input
              id="probe-key"
              type="password"
              value={probeKey}
              onChange={(e) => setProbeKey(e.target.value)}
              placeholder="LLAMA_API_KEY"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={probe.status === 'loading'}
              className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              {probe.status === 'loading' ? 'Checking...' : 'Check endpoint'}
            </button>
          </div>
        </form>

        {probe.status !== 'idle' && (
          <div
            className={`text-xs ${
              probe.status === 'ok'
                ? 'text-emerald-700 dark:text-emerald-400'
                : probe.status === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <p className="font-medium">{probe.message}</p>
            {probe.models && probe.models.length > 0 && (
              <p className="mt-1 font-mono text-slate-600 dark:text-slate-300">
                Models: {probe.models.join(', ')}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
