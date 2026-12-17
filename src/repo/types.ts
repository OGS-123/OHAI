export type NavSection = 'overview' | 'configure' | 'explorer' | 'runners' | 'export';

export type IntegrationStrategy = 'submodules-and-containers' | 'submodules-only' | 'containers-only';

export type RepoVisibility = 'private' | 'public';

export type RepoLicense = 'MIT' | 'Apache-2.0';

export type KvCacheQuant = 'f16' | 'q8_0' | 'q4_0';

export type FlashAttnMode = 'auto' | 'on' | 'off';

export type GpuBackend = 'cuda' | 'vulkan' | 'rocm' | 'cpu';

export type RunnerCategory = 'free-notebook' | 'free-workspace' | 'self-hosted' | 'cloud-spot';

export type RunnerId =
  | 'colab-t4'
  | 'kaggle-2xt4'
  | 'kaggle-p100'
  | 'lightning-t4'
  | 'local-nvidia'
  | 'aws-g4dn'
  | 'gcp-t4'
  | 'azure-nc4'
  | 'k8s-gpu';

export type ExecutionTopology = 'hybrid' | 'headless-ci' | 'split-tunnel' | 'local-docker';

export type TunnelProvider = 'cloudflare' | 'tailscale' | 'none';

export type CmlCloudProvider = 'aws' | 'gcp' | 'azure' | 'kubernetes' | null;

export interface UpstreamRepo {
  id: 'openhands' | 'llama-cpp' | 'cml';
  name: string;
  requestedUrl: string;
  canonicalUrl: string;
  gitUrl: string;
  submodulePath: string;
  license: string;
  role: string;
  containerOrAction: string;
  notes: string;
}

export interface ModelPreset {
  id: string;
  label: string;
  alias: string;
  hfRepo: string;
  paramsLabel: string;
  quant: string;
  weightsGb: number;
  kvGbPer1kFp16: number;
  recommendedCtx: number;
  maxCtx: number;
  layers: number;
  toolCalling: 'strong' | 'good' | 'reasoning';
  summary: string;
}

export interface RunnerProfile {
  id: RunnerId;
  name: string;
  shortName: string;
  category: RunnerCategory;
  categoryLabel: string;
  gpuModel: string;
  gpuCount: number;
  vramGb: number;
  systemRamGb: number;
  computeCap: string;
  costLabel: string;
  quotaLabel: string;
  supportsDocker: boolean;
  cloudProvider: CmlCloudProvider;
  defaultRegion: string;
  instanceType: string;
  defaultBackend: GpuBackend;
  defaultFlashAttn: FlashAttnMode;
  recommendedModelId: string;
  cmlModeLabel: string;
  caveats: string;
}

export interface StackConfig {
  // Repository identity
  owner: string;
  repoName: string;
  defaultBranch: string;
  visibility: RepoVisibility;
  license: RepoLicense;
  integration: IntegrationStrategy;

  // llama.cpp & free model
  modelId: string;
  customHfRepo: string;
  customModelAlias: string;
  customWeightsGb: number;
  contextSize: number;
  gpuLayers: number;
  kvCacheQuant: KvCacheQuant;
  flashAttn: FlashAttnMode;
  enableJinja: boolean;
  requireApiKey: boolean;
  parallelSlots: number;
  llamaPort: number;
  backend: GpuBackend;

  // CML GPU runner
  runnerId: RunnerId;
  runnerLabel: string;
  ephemeralRunner: boolean;
  idleTimeoutSec: number;
  cloudRegion: string;
  cloudHddGb: number;
  cloudSpot: boolean;
  includeAllNotebooks: boolean;

  // OpenHands wiring
  topology: ExecutionTopology;
  tunnelProvider: TunnelProvider;
  openhandsPort: number;
  openhandsImage: string;
  openhandsRuntimeImage: string;
  maxIterations: number;
  triggerIssueComment: boolean;
  triggerLabel: boolean;
  autoCreatePr: boolean;
}

export type FileCategory =
  | 'Workflow'
  | 'Script'
  | 'Docker'
  | 'Config'
  | 'Notebook'
  | 'Docs'
  | 'Git';

export type FileLanguage =
  | 'yaml'
  | 'bash'
  | 'dockerfile'
  | 'toml'
  | 'json'
  | 'markdown'
  | 'makefile'
  | 'ini'
  | 'text';

export interface GeneratedFile {
  path: string;
  content: string;
  language: FileLanguage;
  category: FileCategory;
  description: string;
  executable?: boolean;
  sourceUpstream?: ('openhands' | 'llama-cpp' | 'cml')[];
}

export interface VramEstimate {
  weightsOnGpuGb: number;
  weightsOffloadedCpuGb: number;
  kvCacheGb: number;
  runtimeOverheadGb: number;
  totalGpuGb: number;
  availableGpuGb: number;
  utilizationPct: number;
  fit: 'fits' | 'tight' | 'overflow';
}

export type CheckSeverity = 'pass' | 'warning' | 'conflict';

export interface ValidationCheck {
  id: string;
  severity: CheckSeverity;
  title: string;
  detail: string;
  fixLabel?: string;
  fixPatch?: Partial<StackConfig>;
}

export interface SecretRequirement {
  name: string;
  required: boolean;
  scope: string;
  purpose: string;
  usedBy: string;
}
