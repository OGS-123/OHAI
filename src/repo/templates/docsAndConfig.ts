import { MODEL_PRESETS, UPSTREAM_REPOS, getModel, getRunner } from '../catalog';
import { estimateVram, getRequiredSecrets, sanitizeSlug } from '../validator';
import type { GeneratedFile, StackConfig } from '../types';

function llamaDockerImage(backend: StackConfig['backend']): string {
  switch (backend) {
    case 'cuda':
      return 'ghcr.io/ggml-org/llama.cpp:server-cuda';
    case 'vulkan':
      return 'ghcr.io/ggml-org/llama.cpp:server-vulkan';
    case 'rocm':
      return 'ghcr.io/ggml-org/llama.cpp:server-rocm';
    default:
      return 'ghcr.io/ggml-org/llama.cpp:server';
  }
}

export function generateDocsAndConfig(config: StackConfig): GeneratedFile[] {
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  const vram = estimateVram(config);
  const secrets = getRequiredSecrets(config);
  const owner = sanitizeSlug(config.owner, 'your-username');
  const repo = sanitizeSlug(config.repoName, 'openhands-free-gpu');
  const label = sanitizeSlug(config.runnerLabel, 'cml-gpu');
  const year = new Date().getFullYear();
  const files: GeneratedFile[] = [];

  // .gitignore
  files.push({
    path: '.gitignore',
    language: 'text',
    category: 'Git',
    description: 'Ignore secrets, downloaded GGUF weights, caches, OpenHands runtime state, and transient reports.',
    content: `# Local secrets and environment overrides
.env
.env.local
.env.*.local
*.pem
*.key
kubeconfig*

# Downloaded models and caches
models/*.gguf
models/*.bin
.cache/
.huggingface/

# OpenHands runtime state
.openhands/
.openhands_state/
trajectories/
workspace/

# CML & runner transient artifacts
cml-report.md
runner/
.cml/
*.log
*.pid

# Build artifacts & OS files
build/
__pycache__/
*.pyc
.DS_Store
Thumbs.db
`,
  });

  // .gitmodules
  if (config.integration !== 'containers-only') {
    files.push({
      path: '.gitmodules',
      language: 'ini',
      category: 'Git',
      description: 'Shallow git submodules linking all three upstream repositories under vendor/.',
      sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
      content: `[submodule "vendor/OpenHands"]
\tpath = vendor/OpenHands
\turl = https://github.com/OpenHands/OpenHands.git
\tshallow = true

[submodule "vendor/llama.cpp"]
\tpath = vendor/llama.cpp
\turl = https://github.com/ggml-org/llama.cpp.git
\tshallow = true

[submodule "vendor/cml"]
\tpath = vendor/cml
\turl = https://github.com/iterative/cml.git
\tshallow = true
`,
    });
  }

  // .env.example
  const cloudEnvVars =
    runner.cloudProvider === 'aws'
      ? `
# AWS Spot provisioning (optional — only for cml-gpu-provision.yml)
AWS_ACCESS_KEY_ID=""
AWS_SECRET_ACCESS_KEY=""
`
      : runner.cloudProvider === 'gcp'
        ? `
# GCP Spot provisioning (optional — only for cml-gpu-provision.yml)
GOOGLE_APPLICATION_CREDENTIALS_DATA=""
`
        : runner.cloudProvider === 'azure'
          ? `
# Azure Spot provisioning (optional — only for cml-gpu-provision.yml)
AZURE_CLIENT_ID=""
AZURE_CLIENT_SECRET=""
AZURE_SUBSCRIPTION_ID=""
AZURE_TENANT_ID=""
`
          : '';

  files.push({
    path: '.env.example',
    language: 'ini',
    category: 'Config',
    description: 'Environment template with no embedded secrets. Copy to .env locally before running Docker Compose or scripts.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `# Copy to .env and fill in values locally. Never commit .env.

# --- Repository & CML Runner ---
REPO_URL="https://github.com/${owner}/${repo}"
REPO_TOKEN=""
CML_RUNNER_LABEL="${label}"
CML_RUNNER_SINGLE="${config.ephemeralRunner ? 'true' : 'false'}"
CML_IDLE_TIMEOUT="${config.idleTimeoutSec}"

# --- llama.cpp Inference Server ---
LLAMA_HF_REPO="${model.hfRepo}"
LLAMA_MODEL_ALIAS="${model.alias}"
LLAMA_BACKEND="${config.backend}"
LLAMA_HOST="127.0.0.1"
LLAMA_PORT="${config.llamaPort}"
LLAMA_CTX_SIZE="${config.contextSize}"
LLAMA_GPU_LAYERS="${config.gpuLayers}"
LLAMA_KV_QUANT="${config.kvCacheQuant}"
LLAMA_FLASH_ATTN="${config.flashAttn}"
LLAMA_PARALLEL="${config.parallelSlots}"
LLAMA_REQUIRE_KEY="${config.requireApiKey ? 'true' : 'false'}"
# Generate with: openssl rand -hex 24
LLAMA_API_KEY=""
# Optional Hugging Face read token (faster downloads / gated models)
HF_TOKEN=""

# --- OpenHands Agent ---
OPENHANDS_PORT="${config.openhandsPort}"
OPENHANDS_IMAGE="${config.openhandsImage}"
OPENHANDS_RUNTIME_IMAGE="${config.openhandsRuntimeImage}"
OPENHANDS_MAX_ITERATIONS="${config.maxIterations}"
# Override when running OpenHands locally against a remote GPU tunnel:
LLM_BASE_URL="http://llama-server:${config.llamaPort}/v1"

# --- Tunnel (Split Mode) ---
TUNNEL_PROVIDER="${config.tunnelProvider}"
${config.tunnelProvider === 'tailscale' ? 'TS_AUTHKEY=""\n' : ''}${cloudEnvVars}`,
  });

  // config/openhands.toml
  files.push({
    path: 'config/openhands.toml',
    language: 'toml',
    category: 'Config',
    description: 'OpenHands LiteLLM and runtime configuration pointed at the llama.cpp OpenAI-compatible /v1 endpoint.',
    sourceUpstream: ['openhands', 'llama-cpp'],
    content: `# OpenHands configuration for llama.cpp OpenAI-compatible server.
# Environment variables (LLM_BASE_URL, LLM_API_KEY, LLM_MODEL) override these defaults.

[core]
workspace_base = "."
max_iterations = ${config.maxIterations}
default_agent = "CodeActAgent"
enable_default_condenser = true

[llm]
# The "openai/" prefix tells LiteLLM to speak standard OpenAI Chat Completions to llama-server.
model = "openai/${model.alias}"
base_url = "http://127.0.0.1:${config.llamaPort}/v1"
# Leave blank here; supply LLAMA_API_KEY / LLM_API_KEY via environment or secrets.
api_key = ""
native_tool_calling = ${config.enableJinja ? 'true' : 'false'}
temperature = 0.2
num_retries = 4
retry_min_wait = 4
retry_max_wait = 30
timeout = 300
max_input_tokens = ${config.contextSize}
max_output_tokens = 4096

[sandbox]
timeout = 120
enable_auto_lint = true
`,
  });

  // config/llama-models.json
  files.push({
    path: 'config/llama-models.json',
    language: 'json',
    category: 'Config',
    description: 'Catalog of verified free open-weight GGUF coding models and VRAM estimates.',
    sourceUpstream: ['llama-cpp'],
    content:
      JSON.stringify(
        {
          default_model: model.alias,
          models: MODEL_PRESETS.map((m) => ({
            alias: m.alias,
            hf_repo: m.hfRepo,
            params: m.paramsLabel,
            quant: m.quant,
            weights_gb: m.weightsGb,
            recommended_ctx: m.recommendedCtx,
            max_ctx: m.maxCtx,
          })),
        },
        null,
        2,
      ) + '\n',
  });

  // config/stack.json
  files.push({
    path: 'config/stack.json',
    language: 'json',
    category: 'Config',
    description: 'Machine-readable manifest recording the active runner, model, topology, and upstream repository URLs.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content:
      JSON.stringify(
        {
          repository: `${owner}/${repo}`,
          default_branch: config.defaultBranch,
          integration: config.integration,
          topology: config.topology,
          runner: {
            id: runner.id,
            name: runner.name,
            gpu: runner.gpuModel,
            vram_gb: runner.vramGb,
            supports_docker: runner.supportsDocker,
            label,
            cloud_provider: runner.cloudProvider,
          },
          model: {
            alias: model.alias,
            hf_repo: model.hfRepo,
            context_size: config.contextSize,
            kv_cache_quant: config.kvCacheQuant,
            gpu_layers: config.gpuLayers,
            flash_attn: config.flashAttn,
            jinja: config.enableJinja,
            estimated_vram_gb: vram.totalGpuGb,
          },
          tunnel: config.tunnelProvider,
          upstreams: UPSTREAM_REPOS.map((u) => ({
            name: u.name,
            requested_url: u.requestedUrl,
            canonical_url: u.canonicalUrl,
            license: u.license,
            submodule_path: config.integration === 'containers-only' ? null : u.submodulePath,
          })),
        },
        null,
        2,
      ) + '\n',
  });

  // docker-compose.yml
  const llamaSourceBlock =
    config.integration === 'submodules-only'
      ? `    build:
      context: .
      dockerfile: docker/Dockerfile.llama
      args:
        LLAMA_BACKEND: ${config.backend}`
      : `    image: ${llamaDockerImage(config.backend)}`;

  const llamaCmd: string[] = [
    `      - -hf`,
    `      - \${LLAMA_HF_REPO:-${model.hfRepo}}`,
    `      - --alias`,
    `      - \${LLAMA_MODEL_ALIAS:-${model.alias}}`,
    `      - --host`,
    `      - 0.0.0.0`,
    `      - --port`,
    `      - "${config.llamaPort}"`,
    `      - -ngl`,
    `      - "\${LLAMA_GPU_LAYERS:-${config.gpuLayers}}"`,
    `      - -c`,
    `      - "\${LLAMA_CTX_SIZE:-${config.contextSize}}"`,
    `      - --parallel`,
    `      - "\${LLAMA_PARALLEL:-${config.parallelSlots}}"`,
    `      - --flash-attn`,
    `      - "\${LLAMA_FLASH_ATTN:-${config.flashAttn}}"`,
  ];
  if (config.enableJinja) {
    llamaCmd.push(`      - --jinja`);
  }
  if (config.kvCacheQuant !== 'f16') {
    llamaCmd.push(`      - -ctk`, `      - ${config.kvCacheQuant}`, `      - -ctv`, `      - ${config.kvCacheQuant}`);
  }
  if (runner.gpuCount > 1) {
    llamaCmd.push(`      - --split-mode`, `      - layer`);
  }

  const gpuDeployBlock =
    config.backend === 'cuda'
      ? `    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu]`
      : config.backend === 'vulkan'
        ? `    devices:
      - /dev/dri:/dev/dri`
        : config.backend === 'rocm'
          ? `    devices:
      - /dev/kfd:/dev/kfd
      - /dev/dri:/dev/dri`
          : `    # CPU backend selected (no GPU device reservation)`;

  const tunnelService =
    config.tunnelProvider === 'cloudflare'
      ? `
  tunnel:
    image: cloudflare/cloudflared:latest
    container_name: llama-tunnel
    profiles: ["tunnel"]
    command: ["tunnel", "--no-autoupdate", "--url", "http://llama-server:${config.llamaPort}"]
    depends_on:
      llama-server:
        condition: service_healthy
    restart: unless-stopped
`
      : '';

  files.push({
    path: 'docker-compose.yml',
    language: 'yaml',
    category: 'Docker',
    description: 'Compose stack for running llama-server, OpenHands Web UI, optional Cloudflare tunnel, and CML runner on Docker hosts.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `services:
  llama-server:
${llamaSourceBlock}
    container_name: llama-server
    profiles: ["gpu", "all"]
    ports:
      - "127.0.0.1:\${LLAMA_PORT:-${config.llamaPort}}:${config.llamaPort}"
    environment:
      LLAMA_API_KEY: \${LLAMA_API_KEY:-}
      HF_TOKEN: \${HF_TOKEN:-}
    volumes:
      - llama-cache:/root/.cache/llama.cpp
      - hf-cache:/root/.cache/huggingface
    command:
${llamaCmd.join('\n')}
${gpuDeployBlock}
    healthcheck:
      test: ["CMD-SHELL", "curl -sf http://127.0.0.1:${config.llamaPort}/health || exit 1"]
      interval: 15s
      timeout: 5s
      retries: 40
      start_period: 30s
    restart: unless-stopped

  openhands:
    image: \${OPENHANDS_IMAGE:-${config.openhandsImage}}
    container_name: openhands-app
    profiles: ["ui", "all"]
    ports:
      - "127.0.0.1:\${OPENHANDS_PORT:-${config.openhandsPort}}:3000"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      SANDBOX_RUNTIME_CONTAINER_IMAGE: \${OPENHANDS_RUNTIME_IMAGE:-${config.openhandsRuntimeImage}}
      LLM_MODEL: openai/\${LLAMA_MODEL_ALIAS:-${model.alias}}
      LLM_BASE_URL: \${LLM_BASE_URL:-http://llama-server:${config.llamaPort}/v1}
      LLM_API_KEY: \${LLAMA_API_KEY:-local-no-key}
      WORKSPACE_MOUNT_PATH: \${PWD}
      LOG_ALL_EVENTS: "true"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - openhands-state:/.openhands
      - ./:/opt/workspace_base
    restart: unless-stopped
${tunnelService}
  cml-runner:
    build:
      context: .
      dockerfile: docker/Dockerfile.cml-runner
    container_name: cml-gpu-runner
    profiles: ["runner"]
    environment:
      REPO_URL: \${REPO_URL:-https://github.com/${owner}/${repo}}
      REPO_TOKEN: \${REPO_TOKEN:-}
      CML_RUNNER_LABEL: \${CML_RUNNER_LABEL:-${label}}
      CML_RUNNER_SINGLE: \${CML_RUNNER_SINGLE:-${config.ephemeralRunner ? 'true' : 'false'}}
      CML_IDLE_TIMEOUT: \${CML_IDLE_TIMEOUT:-${config.idleTimeoutSec}}
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - llama-cache:/root/.cache/llama.cpp
      - hf-cache:/root/.cache/huggingface
    restart: "no"

volumes:
  llama-cache:
  hf-cache:
  openhands-state:
`,
  });

  // docker/Dockerfile.llama
  files.push({
    path: 'docker/Dockerfile.llama',
    language: 'dockerfile',
    category: 'Docker',
    description: 'Multi-stage source build of llama-server directly from the vendor/llama.cpp submodule.',
    sourceUpstream: ['llama-cpp'],
    content: `# Build llama-server from the vendored ggml-org/llama.cpp submodule.
# Run ./scripts/bootstrap-submodules.sh before building this image.

ARG CUDA_IMAGE=nvidia/cuda:12.4.1-devel-ubuntu22.04
ARG RUNTIME_IMAGE=nvidia/cuda:12.4.1-runtime-ubuntu22.04
ARG LLAMA_BACKEND=${config.backend}

FROM \${CUDA_IMAGE} AS builder
ARG LLAMA_BACKEND
ARG CUDA_ARCHITECTURES=75;80;86;89

RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq \\
    build-essential cmake ninja-build git libcurl4-openssl-dev pkg-config \\
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src
COPY vendor/llama.cpp /src

RUN set -eux; \\
    FLAGS="-G Ninja -DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=ON -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF"; \\
    if [ "\${LLAMA_BACKEND}" = "cuda" ]; then \\
      FLAGS="\${FLAGS} -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=\${CUDA_ARCHITECTURES}"; \\
    fi; \\
    cmake -B build \${FLAGS}; \\
    cmake --build build --target llama-server -j "$(nproc)"

FROM \${RUNTIME_IMAGE} AS runtime
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq \\
    ca-certificates curl libcurl4 libgomp1 \\
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /src/build/bin/llama-server /usr/local/bin/llama-server
EXPOSE ${config.llamaPort}

ENTRYPOINT ["/usr/local/bin/llama-server"]
`,
  });

  // docker/Dockerfile.cml-runner
  files.push({
    path: 'docker/Dockerfile.cml-runner',
    language: 'dockerfile',
    category: 'Docker',
    description: 'Containerized CML runner image with Node.js, @dvcorg/cml, GitHub CLI, uv, and OpenHands CLI.',
    sourceUpstream: ['cml', 'openhands'],
    content: `FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive \\
    PATH="/root/.local/bin:\${PATH}" \\
    RUNNER_ALLOW_RUNASROOT=1

RUN apt-get update -qq && apt-get install -y -qq \\
    ca-certificates curl git jq openssl gnupg lsb-release \\
    build-essential cmake ninja-build libcurl4-openssl-dev pkg-config \\
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \\
    && apt-get install -y -qq nodejs \\
    && npm install -g @dvcorg/cml \\
    && curl -LsSf https://astral.sh/uv/install.sh | sh \\
    && uv tool install openhands --python 3.12 \\
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/runner-stack
COPY scripts/launch-cml-runner.sh /usr/local/bin/launch-cml-runner
RUN chmod +x /usr/local/bin/launch-cml-runner

ENTRYPOINT ["/usr/local/bin/launch-cml-runner"]
`,
  });

  // Makefile
  files.push({
    path: 'Makefile',
    language: 'makefile',
    category: 'Config',
    description: 'Short commands for bootstrapping submodules, starting Docker profiles, launching CML, and validating configs.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `.PHONY: help bootstrap env up up-gpu up-ui up-tunnel down logs health runner build-llama agent validate

help:
\t@echo "Targets:"
\t@echo "  make bootstrap    Initialize OpenHands, llama.cpp, and CML submodules"
\t@echo "  make env          Create .env from .env.example if missing"
\t@echo "  make up           Start llama-server + OpenHands Web UI via Docker Compose"
\t@echo "  make up-gpu       Start llama-server only"
\t@echo "  make up-ui        Start OpenHands Web UI only (use with remote LLM_BASE_URL)"
\t@echo "  make up-tunnel    Start llama-server + Cloudflare Quick Tunnel"
\t@echo "  make down         Stop all Compose services"
\t@echo "  make logs         Follow Compose logs"
\t@echo "  make health       Check GPU, llama-server, OpenHands, and CLI versions"
\t@echo "  make runner       Register this host as a CML self-hosted GPU runner"
\t@echo "  make build-llama  Compile native llama-server into ~/.local/bin"
\t@echo "  make agent TASK='...'  Run OpenHands headless task against llama-server"
\t@echo "  make validate     Check bash, JSON, TOML, and docker-compose syntax"

env:
\t@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")

bootstrap:
\t${config.integration === 'containers-only' ? '@echo "Containers-only mode: no git submodules configured."' : '@./scripts/bootstrap-submodules.sh'}

up: env
\tdocker compose --profile all up -d

up-gpu: env
\tdocker compose --profile gpu up -d

up-ui: env
\tdocker compose --profile ui up -d

up-tunnel: env
\tdocker compose --profile gpu --profile tunnel up -d

down:
\tdocker compose --profile all --profile tunnel --profile runner down

logs:
\tdocker compose --profile all --profile tunnel logs -f --tail=100

health:
\t@./scripts/healthcheck.sh

runner:
\t@./scripts/launch-cml-runner.sh

build-llama:
\t@./scripts/install-llama-native.sh

agent:
\t@test -n "$(TASK)" || (echo "Provide TASK='your prompt'" && exit 2)
\t@./scripts/run-agent-task.sh "$(TASK)"

validate:
\t@find scripts -type f -name '*.sh' -print0 | xargs -0 -n1 bash -n
\t@python3 -c "import glob, json, tomllib; [json.load(open(p)) for p in glob.glob('config/*.json')+glob.glob('notebooks/*.ipynb')]; [tomllib.load(open(p,'rb')) for p in glob.glob('config/*.toml')]; print('JSON/TOML OK')"
\t@docker compose config --quiet
\t@echo "All checks passed."
`,
  });

  // SECURITY.md
  files.push({
    path: 'SECURITY.md',
    language: 'markdown',
    category: 'Docs',
    description: 'Security boundaries for self-hosted CML runners, tokens, workflow triggers, and tunneled endpoints.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `# Security Policy

Running an autonomous coding agent (**OpenHands**) on a self-hosted GPU runner (**CML**) backed by an inference endpoint (**llama.cpp**) carries concrete trust boundaries:

1. **Prefer a private repository.** GitHub explicitly warns against attaching self-hosted runners to public repositories because untrusted forks can attempt workflow abuse.
2. **Restricted workflow triggers.** \`.github/workflows/openhands-cml-agent.yml\` only responds to \`workflow_dispatch\` and issue/comment events authored by \`OWNER\`, \`MEMBER\`, or \`COLLABORATOR\`. It never uses \`pull_request_target\`.
3. **No shell interpolation of untrusted text.** Issue titles, comment bodies, and dispatch inputs are bound exclusively through \`env:\` variables—never interpolated directly into \`run:\` blocks.
4. **Authenticate tunneled endpoints.** \`scripts/start-tunnel.sh\` refuses to expose \`llama-server\` without \`LLAMA_API_KEY\` configured. When unset, \`scripts/start-llama-server.sh\` generates a fresh 192-bit ephemeral token at \`/tmp/llama-api-key\` with mode \`0600\`.
5. **Never commit secrets or pass tokens in CLI arguments.** \`scripts/launch-cml-runner.sh\` reads \`REPO_TOKEN\` from the environment rather than \`--token\` flags so it does not appear in shell history or \`ps\`.
6. **Pull-request isolation.** Automated agent runs push changes to \`openhands/run-<id>\` and open a Pull Request rather than pushing directly to \`${config.defaultBranch}\`.
`,
  });

  // THIRD_PARTY_NOTICES.md
  files.push({
    path: 'THIRD_PARTY_NOTICES.md',
    language: 'markdown',
    category: 'Docs',
    description: 'Upstream project attribution and license overview for OpenHands, llama.cpp, and CML.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `# Third-Party Notices

This unified repository integrates and orchestrates three independent open-source projects. Each retains its own copyright and license:

1. **OpenHands**
   - Repository: https://github.com/OpenHands/OpenHands
   - License: MIT
   - Role: Autonomous coding agent (Web UI, sandbox runtime, and headless CLI).

2. **llama.cpp**
   - Repository: https://github.com/ggml-org/llama.cpp (formerly https://github.com/ggerganov/llama.cpp)
   - License: MIT
   - Role: Open-weight GGUF model inference engine (\`llama-server\`).

3. **CML (Continuous Machine Learning)**
   - Website / Repository: https://cml.dev/ · https://github.com/iterative/cml
   - License: Apache-2.0
   - Role: Self-hosted runner orchestration, cloud spot provisioning, and CI/CD report comments.
`,
  });

  // LICENSE
  files.push({
    path: 'LICENSE',
    language: 'text',
    category: 'Docs',
    description: `${config.license} license for the glue scripts, workflows, notebooks, and configuration in this repository.`,
    content:
      config.license === 'MIT'
        ? `MIT License

Copyright (c) ${year} ${owner}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`
        : `Apache License, Version 2.0

Copyright ${year} ${owner}

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
`,
  });

  // README.md
  const secretsTable = secrets
    .map((s) => `| \`${s.name}\` | ${s.required ? 'Required' : 'Optional'} | ${s.purpose} |`)
    .join('\n');

  const runnerQuickstart =
    config.runnerId === 'colab-t4'
      ? `1. Open \`notebooks/colab_cml_runner.ipynb\` in Google Colab and select **Runtime → Change runtime type → T4 GPU**.
2. Add \`CML_REPO_TOKEN\` (GitHub PAT with \`repo\` scope) in Colab **Secrets**.
3. Run cells 1–3 to clone the repo, install CML & OpenHands CLI, and build \`llama-server\`.
4. Run **Cell 4A** to attach Colab as a GitHub Actions runner, or **Cell 4B** to serve \`llama-server\` over Cloudflare Tunnel for your local OpenHands Web UI.`
      : config.runnerId === 'kaggle-2xt4' || config.runnerId === 'kaggle-p100'
        ? `1. Import \`notebooks/kaggle_cml_runner.ipynb\` into Kaggle.
2. Select **Accelerator: ${runner.instanceType}** and enable **Internet**.
3. Add \`CML_REPO_TOKEN\` under **Add-ons → Secrets** (plus optional \`HF_TOKEN\` and \`LLAMA_API_KEY\`).
4. Run cells 1–3, then **Cell 4A** for CML GitHub Actions execution or **Cell 4B** for a tunneled \`llama-server\` endpoint.`
        : config.runnerId === 'lightning-t4'
          ? `1. Open a free GPU Studio on Lightning AI and clone this repository.
2. Run \`./scripts/runners/lightning-setup.sh\`.
3. Export \`REPO_TOKEN\` and run \`./scripts/launch-cml-runner.sh\` (or \`./scripts/start-llama-server.sh && ./scripts/start-tunnel.sh\`).`
          : runner.cloudProvider
            ? `1. Configure the required secrets in **Settings → Secrets and variables → Actions**.
2. Run the **CML Provision Cloud GPU Runner** workflow (\`gh workflow run cml-gpu-provision.yml\`).
3. Once the runner registers with label \`${label}\`, trigger **OpenHands Agent (CML + llama.cpp)**.`
            : `1. Copy \`.env.example\` to \`.env\` and set \`LLAMA_API_KEY\` (e.g. \`openssl rand -hex 24\`).
2. Start the full stack locally with \`make up\` (or \`./scripts/start-llama-server.sh\` + \`./scripts/start-openhands.sh\`).
3. To accept GitHub Actions jobs on this machine, export \`REPO_TOKEN\` and run \`make runner\`.`;

  files.push({
    path: 'README.md',
    language: 'markdown',
    category: 'Docs',
    description: 'Primary repository documentation covering architecture, upstream repos, secrets, and runner quickstart.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `# ${repo}

A unified GitHub repository combining **OpenHands**, **llama.cpp**, and **CML** to run autonomous coding agents on free open-weight GGUF models and third-party GPU runners.

## Combined Upstream Repositories

| Component | Upstream | License | Integration |
| :--- | :--- | :--- | :--- |
| **OpenHands** | [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) | MIT | ${config.integration === 'containers-only' ? 'Docker image & uv CLI' : '`vendor/OpenHands` submodule + Docker/CLI'} |
| **llama.cpp** | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) *(redirects from \`ggerganov/llama.cpp\`)* | MIT | ${config.integration === 'containers-only' ? 'Official server image / native build' : '`vendor/llama.cpp` submodule + server image/build'} |
| **CML** | [cml.dev](https://cml.dev/) · [iterative/cml](https://github.com/iterative/cml) | Apache-2.0 | ${config.integration === 'containers-only' ? '`iterative/setup-cml@v2` & `@dvcorg/cml`' : '`vendor/cml` submodule + `setup-cml@v2`'} |

## Active Configuration

- **Target runner:** ${runner.name} (${runner.gpuModel} · ${runner.vramGb} GB VRAM · ${runner.costLabel})
- **Default model:** \`${model.hfRepo}\` (alias \`openai/${model.alias}\`)
- **Estimated VRAM:** ${vram.totalGpuGb.toFixed(1)} GB / ${runner.vramGb} GB (context \`${config.contextSize}\`, KV cache \`${config.kvCacheQuant}\`, FlashAttention \`${config.flashAttn}\`)
- **Topology:** \`${config.topology}\` · Runner label: \`${label}\` · Tunnel: \`${config.tunnelProvider}\`

## Architecture

\`\`\`text
GitHub (workflow_dispatch / issue comment "/openhands ...")
  │
  ▼
CML Self-Hosted Runner [self-hosted, ${label}]
  ├── llama-server (llama.cpp, OpenAI /v1 + --jinja + --api-key)
  │     └── Free GGUF weights streamed from Hugging Face (-hf)
  ├── Mode A (Headless CI): openhands --headless --task "..."
  │     └── Pushes branch openhands/run-<id> + opens PR + CML report comment
  └── Mode B (Split UI): ${config.tunnelProvider === 'none' ? 'localhost / private LAN' : config.tunnelProvider + ' authenticated tunnel'}
        └── Connects to local OpenHands Web UI (Docker on port ${config.openhandsPort})
\`\`\`

## Quick Start

### 1. Push to GitHub

\`\`\`bash
git init -b ${config.defaultBranch}
chmod +x scripts/*.sh
${config.integration !== 'containers-only' ? './scripts/bootstrap-submodules.sh\n' : ''}git add .
git commit -m "Initial unified OpenHands + llama.cpp + CML stack"
gh repo create ${owner}/${repo} --${config.visibility} --source=. --remote=origin --push
\`\`\`

### 2. Configure Secrets

| Secret | Required | Purpose |
| :--- | :--- | :--- |
${secretsTable}

### 3. Start the GPU Runner (${runner.shortName})

${runnerQuickstart}

### 4. Run an OpenHands Task

- **CLI / Manual dispatch:**
  \`\`\`bash
  gh workflow run openhands-cml-agent.yml \\
    -f mode=headless-agent \\
    -f task="Add unit tests for the healthcheck script"
  \`\`\`
${config.triggerIssueComment ? '- **Issue comment:** Post `/openhands Fix the failing check in ...` on any issue (maintainers only).\n' : ''}- **Local Web UI against a remote GPU tunnel:**
  \`\`\`bash
  LLAMA_API_KEY="<your-key>" ./scripts/start-openhands.sh --base-url "https://<tunnel-url>/v1"
  \`\`\`

## Security & Licenses

See [SECURITY.md](SECURITY.md) for self-hosted runner boundaries and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for upstream license notices.
`,
  });

  return files;
}
