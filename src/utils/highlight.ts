import type { FileLanguage } from '../repo/types';

export type TokenKind = 'plain' | 'comment' | 'key' | 'string' | 'keyword' | 'number' | 'var' | 'heading';

export interface CodeToken {
  text: string;
  kind: TokenKind;
}

export const TOKEN_CLASS: Record<TokenKind, string> = {
  plain: 'text-slate-200',
  comment: 'text-slate-500 italic',
  key: 'text-sky-300',
  string: 'text-emerald-300',
  keyword: 'text-indigo-300 font-medium',
  number: 'text-amber-300',
  var: 'text-cyan-300',
  heading: 'text-sky-200 font-semibold',
};

const BASH_KEYWORDS = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'case', 'esac',
  'function', 'local', 'export', 'return', 'exit', 'set', 'exec', 'source', 'cd', 'echo',
  'printf', 'mkdir', 'chmod', 'cp', 'rm', 'cat', 'true', 'false',
]);

const DOCKER_KEYWORDS = new Set([
  'FROM', 'ARG', 'ENV', 'RUN', 'COPY', 'ADD', 'WORKDIR', 'EXPOSE', 'ENTRYPOINT', 'CMD',
  'VOLUME', 'USER', 'LABEL', 'HEALTHCHECK', 'AS',
]);

export function tokenizeLine(line: string, language: FileLanguage): CodeToken[] {
  if (!line) return [{ text: ' ', kind: 'plain' }];
  const trimmed = line.trimStart();
  const indentLen = line.length - trimmed.length;
  const indent = line.slice(0, indentLen);

  if (language === 'text') {
    return [{ text: line, kind: 'plain' }];
  }

  if (language === 'markdown') {
    if (/^#{1,6}\s/.test(trimmed)) return [{ text: line, kind: 'heading' }];
    if (/^```/.test(trimmed)) return [{ text: line, kind: 'comment' }];
    if (/^\|/.test(trimmed)) return [{ text: line, kind: 'key' }];
    return [{ text: line, kind: 'plain' }];
  }

  if (
    (language === 'yaml' ||
      language === 'bash' ||
      language === 'toml' ||
      language === 'ini' ||
      language === 'makefile' ||
      language === 'dockerfile') &&
    trimmed.startsWith('#')
  ) {
    return [{ text: line, kind: 'comment' }];
  }

  if (language === 'toml' || language === 'ini') {
    if (/^\[.+\]$/.test(trimmed)) return [{ text: line, kind: 'heading' }];
    const eq = line.indexOf('=');
    if (eq > 0) {
      return [
        { text: line.slice(0, eq), kind: 'key' },
        { text: ' = ', kind: 'plain' },
        ...tokenizeValue(line.slice(eq + 1).trimStart()),
      ];
    }
    return [{ text: line, kind: 'plain' }];
  }

  if (language === 'yaml') {
    const match = trimmed.match(/^(-\s+)?([A-Za-z0-9_.-]+)(\s*:)(.*)$/);
    if (match) {
      const tokens: CodeToken[] = [];
      if (indent) tokens.push({ text: indent, kind: 'plain' });
      if (match[1]) tokens.push({ text: match[1], kind: 'plain' });
      tokens.push({ text: match[2], kind: 'key' });
      tokens.push({ text: match[3], kind: 'plain' });
      if (match[4]) tokens.push(...tokenizeValue(match[4]));
      return tokens;
    }
    return tokenizeValue(line);
  }

  if (language === 'json') {
    const match = line.match(/^(\s*)"([^"]+)"(\s*:\s*)(.*)$/);
    if (match) {
      return [
        { text: match[1], kind: 'plain' },
        { text: `"${match[2]}"`, kind: 'key' },
        { text: match[3], kind: 'plain' },
        ...tokenizeValue(match[4]),
      ];
    }
    return tokenizeValue(line);
  }

  if (language === 'dockerfile') {
    const match = trimmed.match(/^([A-Z]+)(\s+)(.*)$/);
    if (match && DOCKER_KEYWORDS.has(match[1])) {
      return [
        ...(indent ? [{ text: indent, kind: 'plain' as const }] : []),
        { text: match[1], kind: 'keyword' },
        { text: match[2], kind: 'plain' },
        ...tokenizeBashSegment(match[3]),
      ];
    }
    return tokenizeBashSegment(line);
  }

  if (language === 'makefile') {
    if (!line.startsWith('\t') && /^[A-Za-z0-9_.-]+\s*:/.test(line)) {
      const colon = line.indexOf(':');
      return [
        { text: line.slice(0, colon), kind: 'heading' },
        { text: line.slice(colon), kind: 'plain' },
      ];
    }
    return tokenizeBashSegment(line);
  }

  return tokenizeBashSegment(line);
}

function tokenizeValue(segment: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const regex = /(\$\{\{[^}]*\}\}|\$\{[^}]+\}|\$[A-Za-z_][A-Za-z0-9_]*|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\b(?:true|false|null)\b|\b\d+(?:\.\d+)?\b|#.*$)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(segment)) !== null) {
    if (m.index > last) tokens.push({ text: segment.slice(last, m.index), kind: 'plain' });
    const val = m[0];
    if (val.startsWith('#')) tokens.push({ text: val, kind: 'comment' });
    else if (val.startsWith('$')) tokens.push({ text: val, kind: 'var' });
    else if (val.startsWith('"') || val.startsWith("'")) tokens.push({ text: val, kind: 'string' });
    else if (val === 'true' || val === 'false' || val === 'null') tokens.push({ text: val, kind: 'keyword' });
    else tokens.push({ text: val, kind: 'number' });
    last = m.index + val.length;
  }
  if (last < segment.length) tokens.push({ text: segment.slice(last), kind: 'plain' });
  return tokens;
}

function tokenizeBashSegment(segment: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const regex = /(\$\{\{[^}]*\}\}|\$\{[^}]+\}|\$[A-Za-z_][A-Za-z0-9_]*|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\s#.*$|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(segment)) !== null) {
    if (m.index > last) tokens.push({ text: segment.slice(last, m.index), kind: 'plain' });
    const val = m[0];
    if (val.trimStart().startsWith('#')) tokens.push({ text: val, kind: 'comment' });
    else if (val.startsWith('$')) tokens.push({ text: val, kind: 'var' });
    else if (val.startsWith('"') || val.startsWith("'")) tokens.push({ text: val, kind: 'string' });
    else if (BASH_KEYWORDS.has(val)) tokens.push({ text: val, kind: 'keyword' });
    else tokens.push({ text: val, kind: 'plain' });
    last = m.index + val.length;
  }
  if (last < segment.length) tokens.push({ text: segment.slice(last), kind: 'plain' });
  return tokens;
}
