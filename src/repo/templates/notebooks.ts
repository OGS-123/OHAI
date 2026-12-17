import { getModel } from '../catalog';
import { sanitizeSlug } from '../validator';
import type { GeneratedFile, StackConfig } from '../types';

interface NbCell {
  cell_type: 'markdown' | 'code';
  metadata: Record<string, unknown>;
  source: string[];
  execution_count?: null;
  outputs?: [];
}

function toLines(text: string): string[] {
  const raw = text.trimEnd().split('\n');
  return raw.map((line, i) => (i < raw.length - 1 ? `${line}\n` : line));
}

function md(text: string): NbCell {
  return { cell_type: 'markdown', metadata: {}, source: toLines(text) };
}

function code(text: string): NbCell {
  return { cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: toLines(text) };
}

function buildNotebook(cells: NbCell[], title: string, accelerator: 'GPU'): string {
  return (
    JSON.stringify(
      {
        nbformat: 4,
        nbformat_minor: 5,
        metadata: {
          colab: { name: title, provenance: [], gpuType: 'T4' },
          accelerator,
          kernelspec: {
            display_name: 'Python 3',
            language: 'python',
            name: 'python3',
          },
          language_info: {
            name: 'python',
            version: '3.12',
          },
        },
        cells,
      },
      null,
      2,
    ) + '\n'
  );
}

export function generateNotebooks(config: StackConfig): GeneratedFile[] {
  const model = getModel(config);
  const owner = sanitizeSlug(config.owner, 'your-username');
  const repo = sanitizeSlug(config.repoName, 'openhands-free-gpu');
  const label = sanitizeSlug(config.runnerLabel, 'cml-gpu');
  const files: GeneratedFile[] = [];

  const wantColab = config.includeAllNotebooks || config.runnerId === 'colab-t4';
  const wantKaggle =
    config.includeAllNotebooks || config.runnerId === 'kaggle-2xt4' || config.runnerId === 'kaggle-p100';

  if (wantColab) {
    const colabCells: NbCell[] = [
      md(`# OpenHands + llama.cpp + CML — Google Colab Free GPU Runner

This notebook turns a free Google Colab **T4 (15 GB VRAM)** runtime into a temporary GPU backend for **${owner}/${repo}**.

Before running:
1. Open **Runtime → Change runtime type → T4 GPU**.
2. In Colab's left sidebar (**Secrets / key icon**), add \`CML_REPO_TOKEN\` (GitHub PAT with \`repo\` scope) and optionally \`HF_TOKEN\` and \`LLAMA_API_KEY\`.
3. Choose **Mode A** (register as a CML GitHub Actions runner) or **Mode B** (start \`llama-server\` + Cloudflare Tunnel for your local OpenHands Web UI).`),

      md(`## 1. Verify GPU and load repository secrets`),
      code(`!nvidia-smi --query-gpu=name,memory.total,compute_cap --format=csv

import os
from getpass import getpass

REPO_OWNER = "${owner}"
REPO_NAME = "${repo}"
RUNNER_LABEL = "${label}"
HF_MODEL = "${model.hfRepo}"

def read_secret(name: str, required: bool = False) -> str:
    try:
        from google.colab import userdata
        val = userdata.get(name)
        if val:
            return val.strip()
    except Exception:
        pass
    if required:
        return getpass(f"Enter {name}: ").strip()
    return ""

os.environ["REPO_URL"] = f"https://github.com/{REPO_OWNER}/{REPO_NAME}"
os.environ["REPO_TOKEN"] = read_secret("CML_REPO_TOKEN", required=True)
os.environ["CML_RUNNER_LABEL"] = RUNNER_LABEL
os.environ["LLAMA_HF_REPO"] = HF_MODEL

hf_token = read_secret("HF_TOKEN")
if hf_token:
    os.environ["HF_TOKEN"] = hf_token

llama_key = read_secret("LLAMA_API_KEY")
if llama_key:
    os.environ["LLAMA_API_KEY"] = llama_key

print("Configured target:", os.environ["REPO_URL"])`),

      md(`## 2. Clone repository and install CML + OpenHands CLI`),
      code(`import os, subprocess

repo_dir = "/content/${repo}"
if not os.path.isdir(repo_dir):
    # Clone using an ephemeral askpass helper so the token is never written to .git/config
    clone_url = f"https://x-access-token@github.com/${owner}/${repo}.git"
    askpass = "/tmp/git-askpass.sh"
    with open(askpass, "w") as fh:
        fh.write('#!/bin/sh\\necho "$REPO_TOKEN"\\n')
    os.chmod(askpass, 0o700)
    env = {**os.environ, "GIT_ASKPASS": askpass, "GIT_TERMINAL_PROMPT": "0"}
    subprocess.run(["git", "clone", "--depth", "1", clone_url, repo_dir], check=True, env=env)
    os.remove(askpass)

%cd /content/${repo}
!chmod +x scripts/*.sh
!npm install -g @dvcorg/cml
!curl -LsSf https://astral.sh/uv/install.sh | sh
os.environ["PATH"] = os.path.expanduser("~/.local/bin") + ":" + os.environ["PATH"]
!uv tool install openhands --python 3.12`),

      md(`## 3. Build native \`llama-server\` (CUDA for detected T4)`),
      code(`%cd /content/${repo}
!./scripts/install-llama-native.sh`),

      md(`## 4A. Register as a CML self-hosted GitHub Actions runner

Run this cell to attach Colab to GitHub Actions (triggers **OpenHands Agent** workflows automatically).`),
      code(`%cd /content/${repo}
!RUNNER_ALLOW_RUNASROOT=1 CML_RUNNER_SINGLE=${config.ephemeralRunner ? 'true' : 'false'} ./scripts/launch-cml-runner.sh`),

      md(`## 4B. Alternative — Serve \`llama-server\` + Cloudflare Tunnel for local OpenHands Web UI

Skip cell 4A and run this cell if you want to drive the GPU interactively from \`./scripts/start-openhands.sh\` on your laptop.`),
      code(`%cd /content/${repo}
!./scripts/start-llama-server.sh
!./scripts/start-tunnel.sh
!echo "Model alias: openai/${model.alias}"
!if [ -f /tmp/llama-api-key ]; then echo "Ephemeral key saved inside /tmp/llama-api-key (cat /tmp/llama-api-key to copy)."; fi`),
    ];

    files.push({
      path: 'notebooks/colab_cml_runner.ipynb',
      language: 'json',
      category: 'Notebook',
      description: 'Ready-to-run Google Colab Free (T4 15 GB) notebook to launch a CML runner or tunneled llama-server.',
      sourceUpstream: ['cml', 'llama-cpp', 'openhands'],
      content: buildNotebook(colabCells, 'colab_cml_runner.ipynb', 'GPU'),
    });
  }

  if (wantKaggle) {
    const isP100 = config.runnerId === 'kaggle-p100';
    const kaggleCells: NbCell[] = [
      md(`# OpenHands + llama.cpp + CML — Kaggle Free GPU Runner

This notebook turns a free Kaggle **${isP100 ? 'P100 (16 GB VRAM)' : '2x T4 (30 GB combined VRAM)'}** session (up to 30 hrs/week) into a temporary GPU runner for **${owner}/${repo}**.

Before running:
1. Enable **Accelerator: ${isP100 ? 'GPU P100' : 'GPU T4 x2'}** and toggle **Internet: On** in the right sidebar.
2. Under **Add-ons → Secrets**, store \`CML_REPO_TOKEN\` (GitHub PAT with \`repo\` scope) and optionally \`HF_TOKEN\` and \`LLAMA_API_KEY\`.
3. \`scripts/start-llama-server.sh\` automatically enables \`--split-mode layer\` whenever 2 GPUs are detected.`),

      md(`## 1. Check GPUs and read Kaggle Secrets`),
      code(`!nvidia-smi --query-gpu=index,name,memory.total,compute_cap --format=csv

import os
from getpass import getpass

REPO_OWNER = "${owner}"
REPO_NAME = "${repo}"
RUNNER_LABEL = "${label}"
HF_MODEL = "${model.hfRepo}"

def read_secret(name: str, required: bool = False) -> str:
    try:
        from kaggle_secrets import UserSecretsClient
        val = UserSecretsClient().get_secret(name)
        if val:
            return val.strip()
    except Exception:
        pass
    if required:
        return getpass(f"Enter {name}: ").strip()
    return ""

os.environ["REPO_URL"] = f"https://github.com/{REPO_OWNER}/{REPO_NAME}"
os.environ["REPO_TOKEN"] = read_secret("CML_REPO_TOKEN", required=True)
os.environ["CML_RUNNER_LABEL"] = RUNNER_LABEL
os.environ["LLAMA_HF_REPO"] = HF_MODEL
${isP100 ? 'os.environ["LLAMA_FLASH_ATTN"] = "off"\n' : ''}
for opt in ("HF_TOKEN", "LLAMA_API_KEY", "TS_AUTHKEY"):
    val = read_secret(opt)
    if val:
        os.environ[opt] = val

print("Configured target:", os.environ["REPO_URL"])`),

      md(`## 2. Clone repository and install Node/CML + OpenHands CLI`),
      code(`import os, subprocess, shutil

repo_dir = "/kaggle/working/${repo}"
if not os.path.isdir(repo_dir):
    askpass = "/tmp/git-askpass.sh"
    with open(askpass, "w") as fh:
        fh.write('#!/bin/sh\\necho "$REPO_TOKEN"\\n')
    os.chmod(askpass, 0o700)
    env = {**os.environ, "GIT_ASKPASS": askpass, "GIT_TERMINAL_PROMPT": "0"}
    subprocess.run(
        ["git", "clone", "--depth", "1", f"https://x-access-token@github.com/${owner}/${repo}.git", repo_dir],
        check=True,
        env=env,
    )
    os.remove(askpass)

if not shutil.which("npm"):
    subprocess.run("curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y -qq nodejs", shell=True, check=True)

%cd /kaggle/working/${repo}
!chmod +x scripts/*.sh
!npm install -g @dvcorg/cml
!curl -LsSf https://astral.sh/uv/install.sh | sh
os.environ["PATH"] = os.path.expanduser("~/.local/bin") + ":" + os.environ["PATH"]
!uv tool install openhands --python 3.12`),

      md(`## 3. Compile native \`llama-server\` for detected GPU architecture`),
      code(`%cd /kaggle/working/${repo}
!./scripts/install-llama-native.sh`),

      md(`## 4A. Register as a CML self-hosted GitHub Actions runner`),
      code(`%cd /kaggle/working/${repo}
!RUNNER_ALLOW_RUNASROOT=1 CML_RUNNER_SINGLE=${config.ephemeralRunner ? 'true' : 'false'} ./scripts/launch-cml-runner.sh`),

      md(`## 4B. Alternative — Start dual-GPU \`llama-server\` + Cloudflare Tunnel`),
      code(`%cd /kaggle/working/${repo}
!./scripts/start-llama-server.sh
!./scripts/start-tunnel.sh
!./scripts/healthcheck.sh`),
    ];

    files.push({
      path: 'notebooks/kaggle_cml_runner.ipynb',
      language: 'json',
      category: 'Notebook',
      description: 'Ready-to-run Kaggle Free (2x T4 30 GB / P100 16 GB) notebook with automatic layer-split support.',
      sourceUpstream: ['cml', 'llama-cpp', 'openhands'],
      content: buildNotebook(kaggleCells, 'kaggle_cml_runner.ipynb', 'GPU'),
    });
  }

  return files;
}
