import { getModel, getRunner } from './catalog';
import type {
  ModelPreset,
  SecretRequirement,
  StackConfig,
  ValidationCheck,
  VramEstimate,
} from './types';

const KV_QUANT_MULTIPLIER: Record<StackConfig['kvCacheQuant'], number> = {
  f16: 1.0,
  q8_0: 0.53,
  q4_0: 0.28,
};

export function sanitizeSlug(value: string, fallback: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

export function estimateVramFor(
  model: ModelPreset,
  availableGpuGb: number,
  gpuCount: number,
  contextSize: number,
  kvCacheQuant: StackConfig['kvCacheQuant'],
  gpuLayers: number,
  parallelSlots: number,
  backend: StackConfig['backend'],
): VramEstimate {
  if (backend === 'cpu' || availableGpuGb <= 0) {
    const kvCacheGb = round2(
      (contextSize / 1024) * model.kvGbPer1kFp16 * KV_QUANT_MULTIPLIER[kvCacheQuant] * parallelSlots,
    );
    return {
      weightsOnGpuGb: 0,
      weightsOffloadedCpuGb: round2(model.weightsGb),
      kvCacheGb,
      runtimeOverheadGb: 0,
      totalGpuGb: 0,
      availableGpuGb: 0,
      utilizationPct: 0,
      fit: 'fits',
    };
  }

  const ratio = Math.min(1, Math.max(0, gpuLayers >= 99 ? 1 : gpuLayers / Math.max(1, model.layers)));
  const weightsOnGpuGb = round2(model.weightsGb * ratio);
  const weightsOffloadedCpuGb = round2(model.weightsGb - weightsOnGpuGb);
  const kvCacheGb = round2(
    (contextSize / 1024) * model.kvGbPer1kFp16 * KV_QUANT_MULTIPLIER[kvCacheQuant] * parallelSlots * ratio,
  );
  const runtimeOverheadGb = round2(0.85 + Math.max(0, gpuCount - 1) * 0.45);
  const totalGpuGb = round2(weightsOnGpuGb + kvCacheGb + runtimeOverheadGb);
  const utilizationPct = availableGpuGb > 0 ? Math.round((totalGpuGb / availableGpuGb) * 100) : 0;

  let fit: VramEstimate['fit'] = 'fits';
  if (totalGpuGb > availableGpuGb) {
    fit = 'overflow';
  } else if (utilizationPct >= 86) {
    fit = 'tight';
  }

  return {
    weightsOnGpuGb,
    weightsOffloadedCpuGb,
    kvCacheGb,
    runtimeOverheadGb,
    totalGpuGb,
    availableGpuGb,
    utilizationPct,
    fit,
  };
}

export function estimateVram(config: StackConfig): VramEstimate {
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  return estimateVramFor(
    model,
    runner.vramGb,
    runner.gpuCount,
    config.contextSize,
    config.kvCacheQuant,
    config.gpuLayers,
    config.parallelSlots,
    config.backend,
  );
}

export function validateConfig(config: StackConfig): ValidationCheck[] {
  const checks: ValidationCheck[] = [];
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  const vram = estimateVram(config);

  // 1. VRAM capacity
  if (config.backend === 'cpu') {
    checks.push({
      id: 'backend-cpu',
      severity: 'warning',
      title: 'CPU-only inference selected',
      detail: `${model.label} will run on system RAM (${model.weightsGb} GB weights). Switch to CUDA to use ${runner.gpuModel}.`,
      fixLabel: 'Use CUDA',
      fixPatch: { backend: runner.defaultBackend, gpuLayers: 99 },
    });
  } else if (vram.fit === 'overflow') {
    const canLowerKv = config.kvCacheQuant === 'f16';
    const canLowerCtx = config.contextSize > 16384;
    const fixPatch: Partial<StackConfig> = canLowerKv
      ? { kvCacheQuant: 'q8_0' }
      : canLowerCtx
        ? { contextSize: 16384, kvCacheQuant: 'q4_0' }
        : { modelId: runner.recommendedModelId, contextSize: 16384, kvCacheQuant: 'q8_0', gpuLayers: 99 };
    checks.push({
      id: 'vram-overflow',
      severity: 'conflict',
      title: 'Estimated VRAM exceeds runner capacity',
      detail: `Needs ${vram.totalGpuGb.toFixed(1)} GB on ${runner.shortName} (${runner.vramGb} GB VRAM). Lower context, quantize KV cache, offload fewer layers, or choose a smaller model.`,
      fixLabel: canLowerKv
        ? 'Use q8_0 KV cache'
        : canLowerCtx
          ? 'Drop to 16K + q4_0'
          : 'Apply recommended model',
      fixPatch,
    });
  } else if (vram.fit === 'tight') {
    checks.push({
      id: 'vram-tight',
      severity: 'warning',
      title: 'Tight VRAM headroom',
      detail: `Estimated ${vram.totalGpuGb.toFixed(1)} GB of ${runner.vramGb} GB (${vram.utilizationPct}%). Long tool outputs or compute buffers may trigger OOM.`,
      fixLabel: config.kvCacheQuant !== 'q4_0' ? 'Use q4_0 KV cache' : 'Set context to 16K',
      fixPatch: config.kvCacheQuant !== 'q4_0' ? { kvCacheQuant: 'q4_0' } : { contextSize: Math.min(config.contextSize, 16384) },
    });
  } else {
    checks.push({
      id: 'vram-ok',
      severity: 'pass',
      title: 'Model fits runner VRAM',
      detail: `Estimated ${vram.totalGpuGb.toFixed(1)} GB of ${runner.vramGb} GB (${vram.utilizationPct}%) including KV cache and runtime overhead.`,
    });
  }

  // 2. Context limit vs model native max
  if (config.contextSize > model.maxCtx) {
    checks.push({
      id: 'ctx-exceeds-model',
      severity: 'warning',
      title: 'Context exceeds model default window',
      detail: `${model.label} supports up to ${model.maxCtx.toLocaleString()} tokens natively without RoPE scaling.`,
      fixLabel: `Set to ${model.maxCtx / 1024}K`,
      fixPatch: { contextSize: model.maxCtx },
    });
  }

  // 3. Docker daemon compatibility
  if (!runner.supportsDocker && config.topology === 'local-docker') {
    checks.push({
      id: 'docker-unsupported',
      severity: 'conflict',
      title: 'Selected runner has no Docker daemon',
      detail: `${runner.name} cannot run Docker Compose directly. Switch to Hybrid or Split Tunnel so llama-server runs natively on the GPU and OpenHands runs via CLI or your local Docker host.`,
      fixLabel: 'Switch to Hybrid',
      fixPatch: { topology: 'hybrid' },
    });
  } else {
    checks.push({
      id: 'runtime-compat',
      severity: 'pass',
      title: 'Runtime matches runner capabilities',
      detail: runner.supportsDocker
        ? `${runner.shortName} supports Docker Compose for both llama-server and OpenHands sandbox containers.`
        : `${runner.shortName} will install native llama-server and OpenHands CLI via uv (no Docker required on the runner).`,
    });
  }

  // 4. Public repository + self-hosted runner security
  if (config.visibility === 'public') {
    checks.push({
      id: 'public-repo-risk',
      severity: 'warning',
      title: 'Self-hosted runner on a public repository',
      detail: 'Generated workflows restrict issue triggers to OWNER, MEMBER, and COLLABORATOR, and never run on pull_request_target. A private repository is still strongly recommended.',
      fixLabel: 'Mark as private',
      fixPatch: { visibility: 'private' },
    });
  } else {
    checks.push({
      id: 'private-repo-ok',
      severity: 'pass',
      title: 'Private repository runner boundary',
      detail: 'Workflows also enforce maintainer author_association checks and bind user text strictly through env variables.',
    });
  }

  // 5. Jinja tool calling
  if (!config.enableJinja) {
    checks.push({
      id: 'jinja-disabled',
      severity: 'warning',
      title: 'Jinja chat templates disabled',
      detail: 'OpenHands relies on structured OpenAI tool calling. Disabling --jinja causes most modern coding models to emit malformed function calls.',
      fixLabel: 'Enable --jinja',
      fixPatch: { enableJinja: true },
    });
  }

  // 6. Tunnel without API key
  if (
    config.tunnelProvider !== 'none' &&
    (config.topology === 'split-tunnel' || config.topology === 'hybrid') &&
    !config.requireApiKey
  ) {
    checks.push({
      id: 'tunnel-no-auth',
      severity: 'conflict',
      title: 'External tunnel without API key authentication',
      detail: 'Exposing llama-server over a tunnel without --api-key allows anyone with the URL to execute inference on your GPU runner.',
      fixLabel: 'Require API key',
      fixPatch: { requireApiKey: true },
    });
  }

  // 7. Split mode without tunnel
  if (config.topology === 'split-tunnel' && config.tunnelProvider === 'none') {
    checks.push({
      id: 'split-no-tunnel',
      severity: 'warning',
      title: 'Split mode has no tunnel configured',
      detail: 'Remote GPU runners in notebooks cannot accept inbound connections directly without Cloudflare Tunnel or Tailscale.',
      fixLabel: 'Enable Cloudflare',
      fixPatch: { tunnelProvider: 'cloudflare' },
    });
  }

  // 8. Pascal P100 FlashAttention
  if (runner.computeCap === '6.0' && config.flashAttn === 'on') {
    checks.push({
      id: 'p100-fa',
      severity: 'warning',
      title: 'FlashAttention forced on Pascal P100',
      detail: 'NVIDIA P100 (SM 6.0) lacks Tensor Cores and can fail or stall when --flash-attn on is forced. Use off or auto.',
      fixLabel: 'Set FlashAttn off',
      fixPatch: { flashAttn: 'off' },
    });
  }

  // 9. KV cache quantization requires FlashAttention in llama.cpp
  if (config.kvCacheQuant !== 'f16' && config.flashAttn === 'off') {
    checks.push({
      id: 'kv-needs-fa',
      severity: 'conflict',
      title: 'Quantized KV cache needs FlashAttention',
      detail: `llama-server requires FlashAttention (-fa on/auto) to enable -ctk/-ctv ${config.kvCacheQuant} V-cache quantization.`,
      fixLabel: runner.computeCap === '6.0' ? 'Use f16 KV cache' : 'Set FlashAttn auto',
      fixPatch: runner.computeCap === '6.0' ? { kvCacheQuant: 'f16' } : { flashAttn: 'auto' },
    });
  }

  // 10. Multi-GPU info
  if (runner.gpuCount > 1) {
    checks.push({
      id: 'multi-gpu-split',
      severity: 'pass',
      title: `Multi-GPU layer split enabled (${runner.gpuCount}x GPU)`,
      detail: 'Scripts pass --split-mode layer automatically so weights and KV cache distribute across both T4 devices.',
    });
  }

  // 11. Model alias / custom repo validation
  if (config.modelId === 'custom' && !config.customHfRepo.includes('/')) {
    checks.push({
      id: 'custom-hf-format',
      severity: 'conflict',
      title: 'Custom Hugging Face repo looks incomplete',
      detail: 'Expected format is org/model-repo:QUANT (for example, unsloth/Qwen3-8B-GGUF:Q4_K_M).',
    });
  }

  return checks;
}

export function getRequiredSecrets(config: StackConfig): SecretRequirement[] {
  const runner = getRunner(config.runnerId);
  const secrets: SecretRequirement[] = [
    {
      name: 'CML_REPO_TOKEN',
      required: true,
      scope: 'Classic PAT: repo (and workflow if editing workflows) — or Fine-grained PAT with Administration: Read/Write + Actions: Read/Write + Pull requests: Read/Write',
      purpose: 'Passed as REPO_TOKEN to cml runner launch so the GPU machine can register itself as a temporary self-hosted GitHub runner.',
      usedBy: runner.cloudProvider ? 'cml-gpu-provision.yml' : 'Notebook / launch-cml-runner.sh (keep in runner secrets, not in git)',
    },
  ];

  if (config.requireApiKey) {
    secrets.push({
      name: 'LLAMA_API_KEY',
      required: false,
      scope: 'Random 32+ char hex string (openssl rand -hex 24)',
      purpose: 'Authenticates OpenHands requests to llama-server. If omitted, start-llama-server.sh generates a fresh ephemeral token per run.',
      usedBy: 'openhands-cml-agent.yml · .env',
    });
  }

  secrets.push({
    name: 'HF_TOKEN',
    required: false,
    scope: 'Hugging Face Read access token',
    purpose: 'Speeds up Hugging Face Hub GGUF downloads (higher rate limit) and enables gated model repositories.',
    usedBy: 'llama-server (-hf)',
  });

  if (config.tunnelProvider === 'tailscale') {
    secrets.push({
      name: 'TS_AUTHKEY',
      required: true,
      scope: 'Tailscale ephemeral reusable auth key (tag:cml-gpu)',
      purpose: 'Joins the ephemeral GPU runner to your private tailnet so your local OpenHands Web UI reaches llama-server without exposing a public URL.',
      usedBy: 'scripts/start-tunnel.sh · openhands-cml-agent.yml',
    });
  }

  if (runner.cloudProvider === 'aws') {
    secrets.push(
      {
        name: 'AWS_ACCESS_KEY_ID',
        required: true,
        scope: 'IAM user/role with EC2 Spot instance launch & terminate rights',
        purpose: 'Authenticates CML Terraform to provision and terminate the g4dn.xlarge GPU instance.',
        usedBy: 'cml-gpu-provision.yml',
      },
      {
        name: 'AWS_SECRET_ACCESS_KEY',
        required: true,
        scope: 'Paired IAM secret access key',
        purpose: 'Secret key paired with AWS_ACCESS_KEY_ID for CML cloud runner provisioning.',
        usedBy: 'cml-gpu-provision.yml',
      },
    );
  } else if (runner.cloudProvider === 'gcp') {
    secrets.push({
      name: 'GOOGLE_APPLICATION_CREDENTIALS_DATA',
      required: true,
      scope: 'Service account JSON with Compute Admin + Service Account User',
      purpose: 'Allows CML to create a preemptible Compute Engine VM with an attached T4 GPU.',
      usedBy: 'cml-gpu-provision.yml',
    });
  } else if (runner.cloudProvider === 'azure') {
    secrets.push(
      {
        name: 'AZURE_CLIENT_ID',
        required: true,
        scope: 'Service Principal appId',
        purpose: 'Azure Service Principal credentials used by CML Terraform.',
        usedBy: 'cml-gpu-provision.yml',
      },
      {
        name: 'AZURE_CLIENT_SECRET',
        required: true,
        scope: 'Service Principal password',
        purpose: 'Secret for Azure Service Principal authentication.',
        usedBy: 'cml-gpu-provision.yml',
      },
      {
        name: 'AZURE_SUBSCRIPTION_ID',
        required: true,
        scope: 'Target Azure Subscription UUID',
        purpose: 'Subscription where the spot GPU VM is provisioned.',
        usedBy: 'cml-gpu-provision.yml',
      },
      {
        name: 'AZURE_TENANT_ID',
        required: true,
        scope: 'Microsoft Entra Tenant UUID',
        purpose: 'Tenant ID for the Azure Service Principal.',
        usedBy: 'cml-gpu-provision.yml',
      },
    );
  } else if (runner.cloudProvider === 'kubernetes') {
    secrets.push({
      name: 'KUBECONFIG_DATA',
      required: true,
      scope: 'Base64-encoded kubeconfig with Pod create/delete rights in target namespace',
      purpose: 'Allows CML to schedule a temporary GPU runner Pod via --cloud=kubernetes.',
      usedBy: 'cml-gpu-provision.yml',
    });
  }

  return secrets;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
