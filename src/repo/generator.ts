import JSZip from 'jszip';
import { generateDocsAndConfig } from './templates/docsAndConfig';
import { generateNotebooks } from './templates/notebooks';
import { generateScripts } from './templates/scripts';
import { generateWorkflows } from './templates/workflows';
import { sanitizeSlug } from './validator';
import type { GeneratedFile, StackConfig } from './types';

export function generateRepository(
  config: StackConfig,
  overrides: Record<string, string> = {},
): GeneratedFile[] {
  const raw: GeneratedFile[] = [
    ...generateDocsAndConfig(config),
    ...generateWorkflows(config),
    ...generateScripts(config),
    ...generateNotebooks(config),
  ];

  const merged = raw.map((file) =>
    Object.prototype.hasOwnProperty.call(overrides, file.path)
      ? { ...file, content: overrides[file.path] }
      : file,
  );

  // Stable GitHub-like sort: folders first (alphabetical), then root files (alphabetical)
  return merged.sort((a, b) => {
    const aHasDir = a.path.includes('/');
    const bHasDir = b.path.includes('/');
    if (aHasDir !== bHasDir) return aHasDir ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
}

export async function exportRepoAsZip(config: StackConfig, files: GeneratedFile[]): Promise<Blob> {
  const zip = new JSZip();
  const rootName = sanitizeSlug(config.repoName, 'openhands-free-gpu');
  const root = zip.folder(rootName) ?? zip;

  for (const file of files) {
    root.file(file.path, file.content, {
      unixPermissions: file.executable ? '755' : '644',
    });
  }

  return zip.generateAsync({
    type: 'blob',
    platform: 'UNIX',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function wrapBase64(b64: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join('\n');
}

export function buildSelfExtractingScript(config: StackConfig, files: GeneratedFile[]): string {
  const repo = sanitizeSlug(config.repoName, 'openhands-free-gpu');
  const owner = sanitizeSlug(config.owner, 'your-username');

  const blocks = files.map((file) => {
    const b64 = wrapBase64(utf8ToBase64(file.content));
    const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '';
    const mkdirLine = dir ? `mkdir -p "\${TARGET_DIR}/${dir}"\n` : '';
    const chmodLine = file.executable ? `chmod +x "\${TARGET_DIR}/${file.path}"\n` : '';
    return `${mkdirLine}base64_decode <<'__FILE_B64__' > "\${TARGET_DIR}/${file.path}"
${b64}
__FILE_B64__
${chmodLine}`;
  });

  return `#!/usr/bin/env bash
set -euo pipefail

# Self-extracting generator for ${owner}/${repo}
# Unifies OpenHands/OpenHands, ggml-org/llama.cpp (ggerganov/llama.cpp), and iterative/cml (cml.dev).

TARGET_DIR="\${1:-${repo}}"
if [ -e "\${TARGET_DIR}" ]; then
  echo "Error: target directory '\${TARGET_DIR}' already exists." >&2
  exit 1
fi

base64_decode() {
  if base64 --decode </dev/null >/dev/null 2>&1; then
    base64 --decode
  else
    base64 -D
  fi
}

mkdir -p "\${TARGET_DIR}"
echo "Writing ${files.length} files into \${TARGET_DIR}..."

${blocks.join('\n')}
cd "\${TARGET_DIR}"
if command -v git >/dev/null 2>&1; then
  git init -b ${config.defaultBranch} >/dev/null
  echo "Initialized git repository on branch '${config.defaultBranch}'."
fi

echo ""
echo "Done! Next steps:"
echo "  cd \${TARGET_DIR}"
${config.integration !== 'containers-only' ? 'echo "  ./scripts/bootstrap-submodules.sh"\n' : ''}echo "  git add . && git commit -m \\"Initial unified OpenHands + llama.cpp + CML stack\\""
echo "  gh repo create ${owner}/${repo} --${config.visibility} --source=. --remote=origin --push"
`;
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBytes(text: string): string {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
