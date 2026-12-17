import { getModel, getRunner } from '../catalog';
import { sanitizeSlug } from '../validator';
import type { GeneratedFile, StackConfig } from '../types';

export function generateScripts(config: StackConfig): GeneratedFile[] {
  const model = getModel(config);
  const runner = getRunner(config.runnerId);
  const owner = sanitizeSlug(config.owner, 'your-username');
  const repo = sanitizeSlug(config.repoName, 'openhands-free-gpu');
  const repoUrl = `https://github.com/${owner}/${repo}`;
  const files: GeneratedFile[] = [];

  if (config.integration !== 'containers-only') {
    files.push({
      path: 'scripts/bootstrap-submodules.sh',
      language: 'bash',
      category: 'Script',
      executable: true,
      description: 'Initialize or update the three upstream git submodules (OpenHands, llama.cpp, CML).',
      sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
      content: `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
cd "\${ROOT_DIR}"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Error: run this script inside a git repository (run 'git init -b ${config.defaultBranch}' first)." >&2
  exit 1
fi

ensure_submodule() {
  local name="$1"
  local url="$2"
  local dest="$3"

  if [ -e "\${dest}/.git" ] || [ -f "\${dest}/.git" ]; then
    echo "Submodule already initialized: \${dest}"
    return 0
  fi

  if git config --file .gitmodules --get "submodule.\${name}.url" >/dev/null 2>&1; then
    echo "Cloning registered submodule \${name} (shallow)..."
    git submodule update --init --depth 1 "\${dest}"
  else
    echo "Adding submodule \${name} -> \${dest}..."
    mkdir -p "$(dirname "\${dest}")"
    git submodule add --depth 1 "\${url}" "\${dest}"
  fi
}

ensure_submodule "vendor/OpenHands" "https://github.com/OpenHands/OpenHands.git" "vendor/OpenHands"
ensure_submodule "vendor/llama.cpp" "https://github.com/ggml-org/llama.cpp.git" "vendor/llama.cpp"
ensure_submodule "vendor/cml" "https://github.com/iterative/cml.git" "vendor/cml"

echo ""
echo "Submodules ready:"
git submodule status
echo ""
echo "Note: github.com/ggerganov/llama.cpp redirects to github.com/ggml-org/llama.cpp."
`,
    });
  }

  files.push({
    path: 'scripts/install-llama-native.sh',
    language: 'bash',
    category: 'Script',
    executable: true,
    description: 'Build or locate the native llama-server binary for Docker-less free GPU runners (Colab, Kaggle, Lightning).',
    sourceUpstream: ['llama-cpp'],
    content: `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_BIN="\${LLAMA_INSTALL_BIN:-\${HOME}/.local/bin/llama-server}"
INSTALL_DIR="$(dirname "\${INSTALL_BIN}")"
SRC_DIR="\${LLAMA_SRC_DIR:-\${ROOT_DIR}/vendor/llama.cpp}"
BACKEND="\${LLAMA_BACKEND:-${config.backend}}"

mkdir -p "\${INSTALL_DIR}"

if [ -x "\${INSTALL_BIN}" ] && [ "\${FORCE_REBUILD:-0}" != "1" ]; then
  echo "llama-server already present at \${INSTALL_BIN}"
  "\${INSTALL_BIN}" --version | head -n 5 || true
  exit 0
fi

# Ensure llama.cpp sources exist (uses submodule when checked out, otherwise shallow clones)
if [ ! -f "\${SRC_DIR}/CMakeLists.txt" ]; then
  SRC_DIR="\${HOME}/.cache/llama.cpp-src"
  if [ ! -f "\${SRC_DIR}/CMakeLists.txt" ]; then
    echo "Cloning ggml-org/llama.cpp (canonical fork of ggerganov/llama.cpp)..."
    git clone --depth 1 https://github.com/ggml-org/llama.cpp.git "\${SRC_DIR}"
  else
    echo "Updating cached llama.cpp source at \${SRC_DIR}..."
    git -C "\${SRC_DIR}" fetch --depth 1 origin master && git -C "\${SRC_DIR}" reset --hard FETCH_HEAD
  fi
fi

# Ensure basic build tooling is available on Debian/Ubuntu runners
if command -v apt-get >/dev/null 2>&1; then
  missing_pkgs=()
  for cmd in cmake ninja g++ curl pkg-config; do
    if ! command -v "\${cmd}" >/dev/null 2>&1; then
      case "\${cmd}" in
        ninja) missing_pkgs+=(ninja-build) ;;
        *) missing_pkgs+=("\${cmd}") ;;
      esac
    fi
  done
  if ! pkg-config --exists libcurl 2>/dev/null; then
    missing_pkgs+=(libcurl4-openssl-dev)
  fi
  if [ "\${#missing_pkgs[@]}" -gt 0 ]; then
    echo "Installing build dependencies: \${missing_pkgs[*]}"
    if [ "$(id -u)" -eq 0 ]; then
      apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "\${missing_pkgs[@]}"
    elif command -v sudo >/dev/null 2>&1; then
      sudo apt-get update -qq && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "\${missing_pkgs[@]}"
    fi
  fi
fi

CMAKE_ARGS=(
  -S "\${SRC_DIR}"
  -B "\${SRC_DIR}/build"
  -G Ninja
  -DCMAKE_BUILD_TYPE=Release
  -DLLAMA_CURL=ON
  -DLLAMA_BUILD_TESTS=OFF
  -DLLAMA_BUILD_EXAMPLES=OFF
  -DLLAMA_BUILD_SERVER=ON
  -DBUILD_SHARED_LIBS=OFF
)

if [ "\${BACKEND}" = "cuda" ] && command -v nvcc >/dev/null 2>&1; then
  CMAKE_ARGS+=(-DGGML_CUDA=ON)
  if command -v nvidia-smi >/dev/null 2>&1; then
    ARCHS="$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | tr -d '.' | sort -u | paste -sd ';' -)"
    if [ -n "\${ARCHS}" ]; then
      echo "Targeting detected CUDA compute capability: \${ARCHS}"
      CMAKE_ARGS+=(-DCMAKE_CUDA_ARCHITECTURES="\${ARCHS}")
    fi
  fi
elif [ "\${BACKEND}" = "vulkan" ]; then
  CMAKE_ARGS+=(-DGGML_VULKAN=ON)
elif [ "\${BACKEND}" = "rocm" ]; then
  CMAKE_ARGS+=(-DGGML_HIP=ON)
else
  echo "Building CPU backend (no CUDA compiler detected or CPU requested)."
fi

cmake "\${CMAKE_ARGS[@]}"
cmake --build "\${SRC_DIR}/build" --target llama-server -j "$(nproc)"

cp "\${SRC_DIR}/build/bin/llama-server" "\${INSTALL_BIN}"
chmod +x "\${INSTALL_BIN}"
echo "Installed llama-server to \${INSTALL_BIN}"
`,
  });

  files.push({
    path: 'scripts/start-llama-server.sh',
    language: 'bash',
    category: 'Script',
    executable: true,
    description: 'Start llama-server (native binary or Docker), configure multi-GPU layer split, and wait until /health reports ready.',
    sourceUpstream: ['llama-cpp'],
    content: `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
if [ -f "\${ROOT_DIR}/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "\${ROOT_DIR}/.env"
  set +a
fi

LLAMA_HF_REPO="\${LLAMA_HF_REPO:-${model.hfRepo}}"
LLAMA_MODEL_ALIAS="\${LLAMA_MODEL_ALIAS:-${model.alias}}"
LLAMA_HOST="\${LLAMA_HOST:-127.0.0.1}"
LLAMA_PORT="\${LLAMA_PORT:-${config.llamaPort}}"
LLAMA_CTX_SIZE="\${LLAMA_CTX_SIZE:-${config.contextSize}}"
LLAMA_GPU_LAYERS="\${LLAMA_GPU_LAYERS:-${config.gpuLayers}}"
LLAMA_KV_QUANT="\${LLAMA_KV_QUANT:-${config.kvCacheQuant}}"
LLAMA_FLASH_ATTN="\${LLAMA_FLASH_ATTN:-${config.flashAttn}}"
LLAMA_PARALLEL="\${LLAMA_PARALLEL:-${config.parallelSlots}}"
LLAMA_REQUIRE_KEY="\${LLAMA_REQUIRE_KEY:-${config.requireApiKey ? 'true' : 'false'}}"
LLAMA_LOG_FILE="\${LLAMA_LOG_FILE:-/tmp/llama-server.log}"
LLAMA_PID_FILE="\${LLAMA_PID_FILE:-/tmp/llama-server.pid}"
LLAMA_KEY_FILE="\${LLAMA_KEY_FILE:-/tmp/llama-api-key}"
WAIT_SECONDS="\${LLAMA_WAIT_SECONDS:-600}"

LLAMA_BIN="\${LLAMA_BIN:-\${HOME}/.local/bin/llama-server}"
if [ ! -x "\${LLAMA_BIN}" ]; then
  if command -v llama-server >/dev/null 2>&1; then
    LLAMA_BIN="$(command -v llama-server)"
  else
    "\${ROOT_DIR}/scripts/install-llama-native.sh"
  fi
fi

# Stop any prior instance managed by this script
if [ -f "\${LLAMA_PID_FILE}" ]; then
  OLD_PID="$(cat "\${LLAMA_PID_FILE}")"
  if [ -n "\${OLD_PID}" ] && kill -0 "\${OLD_PID}" 2>/dev/null; then
    echo "Stopping previous llama-server (PID \${OLD_PID})..."
    kill "\${OLD_PID}" || true
    sleep 2
  fi
fi

if [ "\${LLAMA_REQUIRE_KEY}" = "true" ]; then
  if [ -z "\${LLAMA_API_KEY:-}" ]; then
    LLAMA_API_KEY="$(openssl rand -hex 24)"
    umask 077
    printf '%s' "\${LLAMA_API_KEY}" > "\${LLAMA_KEY_FILE}"
    echo "Generated ephemeral LLAMA_API_KEY at \${LLAMA_KEY_FILE} (value masked)."
  else
    umask 077
    printf '%s' "\${LLAMA_API_KEY}" > "\${LLAMA_KEY_FILE}"
  fi
fi

ARGS=(
  -hf "\${LLAMA_HF_REPO}"
  --alias "\${LLAMA_MODEL_ALIAS}"
  --host "\${LLAMA_HOST}"
  --port "\${LLAMA_PORT}"
  -ngl "\${LLAMA_GPU_LAYERS}"
  -c "\${LLAMA_CTX_SIZE}"
  --parallel "\${LLAMA_PARALLEL}"
  --flash-attn "\${LLAMA_FLASH_ATTN}"
  --metrics
)
${config.enableJinja ? `ARGS+=(--jinja)` : `# --jinja disabled in config; enable for native OpenHands tool calling`}

if [ "\${LLAMA_KV_QUANT}" != "f16" ]; then
  ARGS+=(-ctk "\${LLAMA_KV_QUANT}" -ctv "\${LLAMA_KV_QUANT}")
fi

if [ "\${LLAMA_REQUIRE_KEY}" = "true" ]; then
  # Pass via environment variable so the key does not appear in 'ps aux'
  export LLAMA_API_KEY
fi

if [ -n "\${HF_TOKEN:-}" ]; then
  ARGS+=(--hf-token "\${HF_TOKEN}")
fi

if command -v nvidia-smi >/dev/null 2>&1; then
  GPU_COUNT="$(nvidia-smi --query-gpu=name --format=csv,noheader | wc -l | tr -d ' ')"
  echo "Detected \${GPU_COUNT} NVIDIA GPU(s):"
  nvidia-smi --query-gpu=index,name,memory.total,compute_cap --format=csv,noheader
  if [ "\${GPU_COUNT}" -gt 1 ]; then
    ARGS+=(--split-mode layer)
  fi
fi

echo "Starting llama-server (\${LLAMA_HF_REPO}) on http://\${LLAMA_HOST}:\${LLAMA_PORT}/v1 ..."
nohup "\${LLAMA_BIN}" "\${ARGS[@]}" > "\${LLAMA_LOG_FILE}" 2>&1 &
SERVER_PID=$!
echo "\${SERVER_PID}" > "\${LLAMA_PID_FILE}"

ELAPSED=0
while [ "\${ELAPSED}" -lt "\${WAIT_SECONDS}" ]; do
  if ! kill -0 "\${SERVER_PID}" 2>/dev/null; then
    echo "Error: llama-server exited unexpectedly. Last 60 log lines:" >&2
    tail -n 60 "\${LLAMA_LOG_FILE}" >&2
    exit 1
  fi

  HTTP_CODE="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:\${LLAMA_PORT}/health" || true)"
  if [ "\${HTTP_CODE}" = "200" ]; then
    echo "llama-server is healthy (PID \${SERVER_PID}, waited \${ELAPSED}s)."
    exit 0
  fi

  if [ $((ELAPSED % 15)) -eq 0 ] && [ "\${ELAPSED}" -gt 0 ]; then
    echo "Waiting for model download/load... (\${ELAPSED}s elapsed, HTTP \${HTTP_CODE})"
  fi
  sleep 3
  ELAPSED=$((ELAPSED + 3))
done

echo "Error: llama-server did not become ready within \${WAIT_SECONDS}s." >&2
tail -n 60 "\${LLAMA_LOG_FILE}" >&2
exit 1
`,
  });

  files.push({
    path: 'scripts/start-openhands.sh',
    language: 'bash',
    category: 'Script',
    executable: true,
    description: 'Launch OpenHands Web UI via Docker (or interactive CLI with --cli) pointed at local or tunneled llama-server.',
    sourceUpstream: ['openhands', 'llama-cpp'],
    content: `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
if [ -f "\${ROOT_DIR}/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "\${ROOT_DIR}/.env"
  set +a
fi

MODE="docker"
BASE_URL="\${LLM_BASE_URL:-http://host.docker.internal:${config.llamaPort}/v1}"
MODEL_ALIAS="\${LLAMA_MODEL_ALIAS:-${model.alias}}"
WORKSPACE_DIR="\${WORKSPACE_BASE:-\${ROOT_DIR}}"
OPENHANDS_PORT="\${OPENHANDS_PORT:-${config.openhandsPort}}"
OPENHANDS_IMAGE="\${OPENHANDS_IMAGE:-${config.openhandsImage}}"
OPENHANDS_RUNTIME_IMAGE="\${OPENHANDS_RUNTIME_IMAGE:-${config.openhandsRuntimeImage}}"
API_KEY="\${LLAMA_API_KEY:-}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --cli) MODE="cli"; shift ;;
    --base-url) BASE_URL="$2"; shift 2 ;;
    --workspace) WORKSPACE_DIR="$2"; shift 2 ;;
    --model) MODEL_ALIAS="$2"; shift 2 ;;
    --port) OPENHANDS_PORT="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: $0 [--cli] [--base-url URL] [--workspace DIR] [--model ALIAS] [--port PORT]"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [ -z "\${API_KEY}" ] && [ -f /tmp/llama-api-key ]; then
  API_KEY="$(cat /tmp/llama-api-key)"
fi
API_KEY="\${API_KEY:-local-no-key}"

export LLM_MODEL="openai/\${MODEL_ALIAS}"
export LLM_BASE_URL="\${BASE_URL}"
export LLM_API_KEY="\${API_KEY}"

if [ "\${MODE}" = "cli" ]; then
  if [ "\${LLM_BASE_URL}" = "http://host.docker.internal:${config.llamaPort}/v1" ]; then
    export LLM_BASE_URL="http://127.0.0.1:${config.llamaPort}/v1"
  fi
  if ! command -v openhands >/dev/null 2>&1; then
    echo "Installing openhands CLI with uv..."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="\${HOME}/.local/bin:\${PATH}"
    uv tool install openhands --python 3.12
  fi
  echo "Launching OpenHands CLI -> \${LLM_MODEL} @ \${LLM_BASE_URL}"
  cd "\${WORKSPACE_DIR}"
  exec openhands
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: Docker is not installed. Re-run with --cli on Docker-less machines." >&2
  exit 1
fi

mkdir -p "\${HOME}/.openhands"
echo "Starting OpenHands Web UI at http://127.0.0.1:\${OPENHANDS_PORT}"
echo "Connected LLM: \${LLM_MODEL} -> \${LLM_BASE_URL}"

exec docker run -it --rm --pull=missing \\
  --name openhands-app \\
  --add-host host.docker.internal:host-gateway \\
  -e SANDBOX_RUNTIME_CONTAINER_IMAGE="\${OPENHANDS_RUNTIME_IMAGE}" \\
  -e SANDBOX_USER_ID="$(id -u)" \\
  -e WORKSPACE_MOUNT_PATH="\${WORKSPACE_DIR}" \\
  -e LLM_MODEL="\${LLM_MODEL}" \\
  -e LLM_BASE_URL="\${LLM_BASE_URL}" \\
  -e LLM_API_KEY="\${LLM_API_KEY}" \\
  -e LOG_ALL_EVENTS=true \\
  -v "\${WORKSPACE_DIR}:/opt/workspace_base" \\
  -v "\${HOME}/.openhands:/.openhands" \\
  -v /var/run/docker.sock:/var/run/docker.sock \\
  -p "\${OPENHANDS_PORT}:3000" \\
  "\${OPENHANDS_IMAGE}"
`,
  });

  files.push({
    path: 'scripts/run-agent-task.sh',
    language: 'bash',
    category: 'Script',
    executable: true,
    description: 'Run OpenHands in headless CLI mode against llama-server and write a markdown summary for CML reporting.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
TASK="\${1:-\${AGENT_TASK:-}}"
REPORT_FILE="\${REPORT_FILE:-\${ROOT_DIR}/cml-report.md}"
TRANSCRIPT_FILE="\${TRANSCRIPT_FILE:-/tmp/openhands-transcript.jsonl}"
MODEL_ALIAS="\${LLAMA_MODEL_ALIAS:-${model.alias}}"
LLAMA_PORT="\${LLAMA_PORT:-${config.llamaPort}}"
MAX_ITERATIONS="\${OPENHANDS_MAX_ITERATIONS:-${config.maxIterations}}"

if [ -z "\${TASK}" ]; then
  echo "Usage: $0 \"<task description>\" (or set AGENT_TASK)" >&2
  exit 2
fi

export PATH="\${HOME}/.local/bin:\${PATH}"
if ! command -v openhands >/dev/null 2>&1; then
  if ! command -v uv >/dev/null 2>&1; then
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="\${HOME}/.local/bin:\${PATH}"
  fi
  echo "Installing OpenHands CLI via uv (Python 3.12)..."
  uv tool install openhands --python 3.12
fi

API_KEY="\${LLAMA_API_KEY:-}"
if [ -z "\${API_KEY}" ] && [ -f /tmp/llama-api-key ]; then
  API_KEY="$(cat /tmp/llama-api-key)"
fi
API_KEY="\${API_KEY:-local-no-key}"

export LLM_MODEL="openai/\${MODEL_ALIAS}"
export LLM_BASE_URL="\${LLM_BASE_URL:-http://127.0.0.1:\${LLAMA_PORT}/v1}"
export LLM_API_KEY="\${API_KEY}"
export OPENHANDS_CONFIG_FILE="\${ROOT_DIR}/config/openhands.toml"
export MAX_ITERATIONS

# Verify llama-server responds before running the agent
curl -sf "http://127.0.0.1:\${LLAMA_PORT}/health" >/dev/null || {
  echo "Error: llama-server is not responding on port \${LLAMA_PORT}." >&2
  exit 1
}

GPU_SUMMARY="CPU only"
if command -v nvidia-smi >/dev/null 2>&1; then
  GPU_SUMMARY="$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | paste -sd ', ' -)"
fi

START_TS="$(date -u +%s)"
echo "Running OpenHands headless task against \${LLM_MODEL} (max iterations: \${MAX_ITERATIONS})..."

set +e
openhands \\
  --headless \\
  --always-approve \\
  --json \\
  --task "\${TASK}" \\
  > "\${TRANSCRIPT_FILE}" 2>&1
AGENT_EXIT=$?
set -e

END_TS="$(date -u +%s)"
DURATION_SEC=$((END_TS - START_TS))

DIFF_STAT="$(git -C "\${ROOT_DIR}" diff --stat || true)"
UNTRACKED="$(git -C "\${ROOT_DIR}" ls-files --others --exclude-standard | grep -v '^cml-report\\.md$' || true)"

STATUS_LABEL="Completed"
if [ "\${AGENT_EXIT}" -ne 0 ]; then
  STATUS_LABEL="Exited with code \${AGENT_EXIT}"
fi

{
  echo "## OpenHands Agent Report"
  echo ""
  echo "| Field | Value |"
  echo "| :--- | :--- |"
  echo "| Status | \${STATUS_LABEL} |"
  echo "| Model | \\\`\${LLM_MODEL}\\\` (\${LLAMA_HF_REPO:-${model.hfRepo}}) |"
  echo "| GPU Runner | \${GPU_SUMMARY} |"
  echo "| Duration | \${DURATION_SEC}s |"
  echo "| Max Iterations | \${MAX_ITERATIONS} |"
  echo ""
  echo '### Task'
  echo ""
  echo '\`\`\`text'
  printf '%s\\n' "\${TASK}"
  echo '\`\`\`'
  echo ""
  echo "### Modified Files"
  echo ""
  if [ -n "\${DIFF_STAT}" ] || [ -n "\${UNTRACKED}" ]; then
    echo '\`\`\`text'
    [ -n "\${DIFF_STAT}" ] && printf '%s\\n' "\${DIFF_STAT}"
    if [ -n "\${UNTRACKED}" ]; then
      echo ""
      echo "Untracked files:"
      printf '%s\\n' "\${UNTRACKED}"
    fi
    echo '\`\`\`'
  else
    echo "No repository files were modified."
  fi
  echo ""
  echo "### Transcript Tail (last 25 lines)"
  echo ""
  echo '\`\`\`text'
  tail -n 25 "\${TRANSCRIPT_FILE}" 2>/dev/null | sed -E 's/(ghp_|github_pat_|hf_|tskey-)[A-Za-z0-9_-]+/[REDACTED]/g' || true
  echo '\`\`\`'
} > "\${REPORT_FILE}"

echo "Wrote CML report to \${REPORT_FILE}"
exit "\${AGENT_EXIT}"
`,
  });

  files.push({
    path: 'scripts/launch-cml-runner.sh',
    language: 'bash',
    category: 'Script',
    executable: true,
    description: 'Register the current third-party GPU machine as a self-hosted GitHub Actions runner using CML (no --cloud flag).',
    sourceUpstream: ['cml'],
    content: `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
if [ -f "\${ROOT_DIR}/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "\${ROOT_DIR}/.env"
  set +a
fi

REPO_URL="\${REPO_URL:-${repoUrl}}"
RUNNER_LABEL="\${CML_RUNNER_LABEL:-${sanitizeSlug(config.runnerLabel, 'cml-gpu')}}"
IDLE_TIMEOUT="\${CML_IDLE_TIMEOUT:-${config.idleTimeoutSec}}"
RUNNER_SINGLE="\${CML_RUNNER_SINGLE:-${config.ephemeralRunner ? 'true' : 'false'}}"
RUNNER_NAME="\${CML_RUNNER_NAME:-${runner.id}-$(hostname -s 2>/dev/null || echo gpu)}"

if [ -z "\${REPO_TOKEN:-}" ]; then
  echo "Error: REPO_TOKEN is required (GitHub PAT with repo scope or fine-grained Administration: write)." >&2
  echo "Export REPO_TOKEN in your environment or runner secrets manager before running this script." >&2
  exit 1
fi

if ! command -v cml >/dev/null 2>&1; then
  if ! command -v npm >/dev/null 2>&1; then
    echo "Error: Node.js / npm is required to install @dvcorg/cml." >&2
    exit 1
  fi
  echo "Installing @dvcorg/cml globally..."
  npm install -g @dvcorg/cml
fi

# Notebook environments (Colab, Kaggle) execute as root inside a container
if [ "$(id -u)" -eq 0 ]; then
  export RUNNER_ALLOW_RUNASROOT=1
fi

# Export REPO_TOKEN rather than passing --token on the CLI to avoid shell history / ps exposure
export REPO_TOKEN

CMD=(
  cml runner launch
  --repo="\${REPO_URL}"
  --labels="\${RUNNER_LABEL}"
  --name="\${RUNNER_NAME}"
  --idle-timeout="\${IDLE_TIMEOUT}"
)

if [ "\${RUNNER_SINGLE}" = "true" ]; then
  CMD+=(--single)
fi

echo "Registering CML self-hosted runner '\${RUNNER_NAME}' for \${REPO_URL}"
echo "Labels: self-hosted, \${RUNNER_LABEL} | Idle timeout: \${IDLE_TIMEOUT}s | Single job: \${RUNNER_SINGLE}"
exec "\${CMD[@]}"
`,
  });

  files.push({
    path: 'scripts/start-tunnel.sh',
    language: 'bash',
    category: 'Script',
    executable: true,
    description: 'Expose an authenticated llama-server endpoint from a remote free GPU runner via Cloudflare Tunnel or Tailscale.',
    sourceUpstream: ['llama-cpp', 'openhands'],
    content: `#!/usr/bin/env bash
set -euo pipefail

PROVIDER="\${TUNNEL_PROVIDER:-${config.tunnelProvider}}"
LLAMA_PORT="\${LLAMA_PORT:-${config.llamaPort}}"
TUNNEL_LOG="\${TUNNEL_LOG:-/tmp/llama-tunnel.log}"
TUNNEL_PID_FILE="\${TUNNEL_PID_FILE:-/tmp/llama-tunnel.pid}"
LLAMA_KEY_FILE="\${LLAMA_KEY_FILE:-/tmp/llama-api-key}"

if [ -z "\${LLAMA_API_KEY:-}" ] && [ -f "\${LLAMA_KEY_FILE}" ]; then
  LLAMA_API_KEY="$(cat "\${LLAMA_KEY_FILE}")"
fi

if [ "\${PROVIDER}" = "none" ]; then
  echo "Tunnel disabled. Reach llama-server locally at http://127.0.0.1:\${LLAMA_PORT}/v1"
  exit 0
fi

if [ -z "\${LLAMA_API_KEY:-}" ] && [ "\${ALLOW_UNAUTHENTICATED_TUNNEL:-0}" != "1" ]; then
  echo "Refusing to open an external tunnel without LLAMA_API_KEY set." >&2
  echo "Set LLAMA_API_KEY (recommended) or start via scripts/start-llama-server.sh first." >&2
  exit 1
fi

if [ "\${PROVIDER}" = "tailscale" ]; then
  if ! command -v tailscale >/dev/null 2>&1; then
    curl -fsSL https://tailscale.com/install.sh | sh
  fi
  if [ -z "\${TS_AUTHKEY:-}" ]; then
    echo "Error: TS_AUTHKEY is required for unattended Tailscale authentication." >&2
    exit 1
  fi
  tailscaled --tun=userspace-networking --socks5-server=localhost:1055 >/tmp/tailscaled.log 2>&1 &
  echo $! > "\${TUNNEL_PID_FILE}"
  sleep 2
  tailscale up --authkey="\${TS_AUTHKEY}" --hostname="cml-llama-$(date +%s)" --accept-dns=false
  TS_IP="$(tailscale ip -4 | head -n 1)"
  echo "Tailscale endpoint ready on your private tailnet: http://\${TS_IP}:\${LLAMA_PORT}/v1"
  exit 0
fi

# Default: Cloudflare Quick Tunnel (free, no account required, temporary URL)
if ! command -v cloudflared >/dev/null 2>&1; then
  mkdir -p "\${HOME}/.local/bin"
  ARCH="$(uname -m)"
  case "\${ARCH}" in
    x86_64) CF_ARCH="amd64" ;;
    aarch64|arm64) CF_ARCH="arm64" ;;
    *) echo "Unsupported arch for cloudflared: \${ARCH}" >&2; exit 1 ;;
  esac
  curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-\${CF_ARCH}" \\
    -o "\${HOME}/.local/bin/cloudflared"
  chmod +x "\${HOME}/.local/bin/cloudflared"
  export PATH="\${HOME}/.local/bin:\${PATH}"
fi

nohup cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:\${LLAMA_PORT}" > "\${TUNNEL_LOG}" 2>&1 &
echo $! > "\${TUNNEL_PID_FILE}"

PUBLIC_URL=""
for _ in $(seq 1 30); do
  PUBLIC_URL="$(grep -oE 'https://[a-zA-Z0-9-]+\\.trycloudflare\\.com' "\${TUNNEL_LOG}" | head -n 1 || true)"
  if [ -n "\${PUBLIC_URL}" ]; then
    break
  fi
  sleep 1
done

if [ -z "\${PUBLIC_URL}" ]; then
  echo "Error: cloudflared did not publish a URL within 30s." >&2
  cat "\${TUNNEL_LOG}" >&2
  exit 1
fi

echo "\${PUBLIC_URL}/v1" > /tmp/llama-tunnel-url
echo "Cloudflare Quick Tunnel active: \${PUBLIC_URL}/v1"
echo ""
echo "Connect your local OpenHands Web UI:"
echo "  LLAMA_API_KEY=<your-key> ./scripts/start-openhands.sh --base-url \"\${PUBLIC_URL}/v1\""
`,
  });

  files.push({
    path: 'scripts/healthcheck.sh',
    language: 'bash',
    category: 'Script',
    executable: true,
    description: 'Inspect GPU status, llama-server health, loaded OpenAI models, OpenHands port, and CML CLI version.',
    sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
    content: `#!/usr/bin/env bash
set -euo pipefail

LLAMA_PORT="\${LLAMA_PORT:-${config.llamaPort}}"
OPENHANDS_PORT="\${OPENHANDS_PORT:-${config.openhandsPort}}"
API_KEY="\${LLAMA_API_KEY:-}"
if [ -z "\${API_KEY}" ] && [ -f /tmp/llama-api-key ]; then
  API_KEY="$(cat /tmp/llama-api-key)"
fi

echo "=== GPU ==="
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv
else
  echo "nvidia-smi not found (CPU host or non-NVIDIA GPU)"
fi

echo ""
echo "=== llama-server (port \${LLAMA_PORT}) ==="
if curl -sf "http://127.0.0.1:\${LLAMA_PORT}/health"; then
  echo ""
  AUTH_ARGS=()
  [ -n "\${API_KEY}" ] && AUTH_ARGS=(-H "Authorization: Bearer \${API_KEY}")
  curl -sf "\${AUTH_ARGS[@]}" "http://127.0.0.1:\${LLAMA_PORT}/v1/models" | head -c 800
  echo ""
else
  echo "llama-server not reachable on 127.0.0.1:\${LLAMA_PORT}"
fi

echo ""
echo "=== OpenHands Web UI (port \${OPENHANDS_PORT}) ==="
if curl -sf -o /dev/null "http://127.0.0.1:\${OPENHANDS_PORT}"; then
  echo "Reachable at http://127.0.0.1:\${OPENHANDS_PORT}"
else
  echo "Not running locally on port \${OPENHANDS_PORT}"
fi

echo ""
echo "=== Tooling ==="
printf 'cml: ' && (command -v cml >/dev/null 2>&1 && cml --version || echo "not installed")
printf 'openhands: ' && (command -v openhands >/dev/null 2>&1 && echo "installed" || echo "not installed")
printf 'docker: ' && (command -v docker >/dev/null 2>&1 && docker --version || echo "not installed")
`,
  });

  if (config.runnerId === 'lightning-t4') {
    files.push({
      path: 'scripts/runners/lightning-setup.sh',
      language: 'bash',
      category: 'Script',
      executable: true,
      description: 'Bootstrap llama-server, OpenHands CLI, and CML inside a persistent Lightning AI Studio GPU workspace.',
      sourceUpstream: ['openhands', 'llama-cpp', 'cml'],
      content: `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/../.." && pwd)"
cd "\${ROOT_DIR}"

export PATH="\${HOME}/.local/bin:\${PATH}"

echo "1. Checking GPU..."
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader

echo "2. Installing CML..."
if ! command -v cml >/dev/null 2>&1; then
  npm install -g @dvcorg/cml
fi

echo "3. Building native llama-server (cached in ~/.local/bin)..."
./scripts/install-llama-native.sh

echo "4. Installing OpenHands CLI via uv..."
if ! command -v openhands >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | sh
  uv tool install openhands --python 3.12
fi

echo "5. Setup complete. To register this Studio as a GitHub Actions runner:"
echo "   export REPO_TOKEN=<your-github-pat>"
echo "   ./scripts/launch-cml-runner.sh"
echo ""
echo "Or run a tunneled llama-server for local OpenHands Web UI:"
echo "   ./scripts/start-llama-server.sh && ./scripts/start-tunnel.sh"
`,
    });
  }

  return files;
}
