#!/usr/bin/env node

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_CONFIG = join('.agents', 'project', 'agent-manager-config.json');
const GLOBAL_FLAGS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
const SAFE_ENV_EXAMPLES = /^\.env\.(?:example|sample|template|dist)$/i;
const SECRET_FILE_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /\.(?:pem|key|p12|pfx)$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)$/i,
  /^(?:credentials|secrets?)\.json$/i,
];

function splitShellSegments(commandLine) {
  const segments = [];
  let current = [];
  let token = '';
  let quote = null;
  let escape = false;

  const pushToken = () => {
    if (token.length > 0) {
      current.push(token);
      token = '';
    }
  };

  const pushSegment = () => {
    pushToken();
    if (current.length > 0) {
      segments.push(current);
      current = [];
    }
  };

  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i];
    if (escape) {
      token += ch;
      escape = false;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") quote = null;
      else token += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === '\\' && i + 1 < commandLine.length && ['"', '\\', '$', '`'].includes(commandLine[i + 1])) {
        escape = true;
      } else {
        token += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === ';' || ch === '\n' || ch === '\r') {
      pushSegment();
      continue;
    }
    if (ch === '&' && commandLine[i + 1] === '&') {
      pushSegment();
      i += 1;
      continue;
    }
    if (ch === '|') {
      pushSegment();
      if (commandLine[i + 1] === '|') i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      pushToken();
      continue;
    }
    token += ch;
  }
  pushSegment();
  return segments;
}

function parseGitInvocation(tokens) {
  let index = 0;
  while (index < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[index])) {
    index += 1;
  }
  if (index >= tokens.length) return null;
  const cmd = basename(tokens[index]).toLowerCase();
  if (cmd !== 'git' && cmd !== 'git.exe') return null;
  index += 1;

  let repoDir = null;
  while (index < tokens.length && tokens[index].startsWith('-')) {
    const flag = tokens[index];
    if (flag === '-C' && index + 1 < tokens.length) {
      repoDir = tokens[index + 1];
      index += 2;
      continue;
    }
    if (GLOBAL_FLAGS_WITH_VALUE.has(flag)) {
      index += 2;
      continue;
    }
    index += 1;
  }
  if (index >= tokens.length) return null;
  return {
    repoDir,
    subcommand: tokens[index].toLowerCase(),
    args: tokens.slice(index + 1),
  };
}

function isSecretPath(arg) {
  if (!arg || arg.startsWith('-')) return false;
  const normalized = arg.replaceAll('\\', '/');
  const name = basename(normalized);
  if (SAFE_ENV_EXAMPLES.test(name)) return false;
  return SECRET_FILE_PATTERNS.some((pattern) => pattern.test(name));
}

function readCommitPolicy(baseDir) {
  if (!baseDir) return 'ask';
  const configPath = join(baseDir, PROJECT_CONFIG);
  if (!existsSync(configPath)) return 'ask';
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
    const policy = parsed?.git?.commitPolicy;
    return ['ask', 'auto', 'off'].includes(policy) ? policy : 'ask';
  } catch {
    return 'ask';
  }
}

function hasShortFlag(args, letter) {
  return args.some((arg) => /^-[^-]/.test(arg) && arg.slice(1).includes(letter));
}

export function evaluateCommand(commandLine, cwd = process.cwd()) {
  if (typeof commandLine !== 'string' || !commandLine.trim()) {
    return { decision: 'allow' };
  }

  let askReason = null;
  for (const tokens of splitShellSegments(commandLine)) {
    const git = parseGitInvocation(tokens);
    if (!git) continue;

    const { subcommand, args, repoDir } = git;
    const effectiveDir = repoDir ? resolve(cwd || process.cwd(), repoDir) : (cwd || process.cwd());

    if (subcommand === 'push') {
      if (args.includes('--force') || hasShortFlag(args, 'f')) {
        return {
          decision: 'deny',
          reason: 'Blocked destructive git push --force. Confirm explicitly with the user before rewriting remote history.',
        };
      }
      if (args.some((arg) => arg === '--force-with-lease' || arg.startsWith('--force-with-lease='))) {
        askReason ??= 'Confirm git push --force-with-lease before updating remote branch history.';
      }
      continue;
    }

    if (subcommand === 'reset' && args.includes('--hard')) {
      return {
        decision: 'deny',
        reason: 'Blocked destructive git reset --hard to protect uncommitted changes.',
      };
    }

    if (subcommand === 'clean') {
      const isDryRun = args.includes('--dry-run') || hasShortFlag(args, 'n');
      const isForce = args.includes('--force') || hasShortFlag(args, 'f');
      if (isForce && !isDryRun) {
        return {
          decision: 'deny',
          reason: 'Blocked destructive git clean -f to protect untracked user files.',
        };
      }
      continue;
    }

    if (subcommand === 'add') {
      if (args.includes('--all') || hasShortFlag(args, 'A') || args.some((arg) => ['.', './', '.\\'].includes(arg))) {
        return {
          decision: 'deny',
          reason: 'Blocked broad git add (-A/--all/.). Stage explicit task file paths instead.',
        };
      }
      const secretArg = args.find((arg) => isSecretPath(arg));
      if (secretArg) {
        return {
          decision: 'deny',
          reason: `Blocked staging potential secret file: ${secretArg}.`,
        };
      }
      continue;
    }

    if (subcommand === 'commit') {
      if (args.includes('--amend')) {
        return {
          decision: 'deny',
          reason: 'Blocked git commit --amend to prevent automatic history rewriting.',
        };
      }
      const policy = readCommitPolicy(effectiveDir);
      if (policy === 'off') {
        return {
          decision: 'deny',
          reason: 'Blocked git commit because .agents/project/agent-manager-config.json sets commitPolicy to "off".',
        };
      }
      if (policy === 'ask') {
        askReason ??= 'Project git.commitPolicy is "ask". Confirm before creating this commit.';
      }
    }
  }

  return askReason ? { decision: 'ask', reason: askReason } : { decision: 'allow' };
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function isEntryPoint(argvPath, metaUrl) {
  if (!argvPath) return false;
  const resolvedArgv = resolve(argvPath);
  const target = resolve(fileURLToPath(metaUrl));
  if (resolvedArgv === target) return true;
  try {
    return realpathSync(resolvedArgv) === realpathSync(target);
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1], import.meta.url)) {
  try {
    const raw = readStdin().trim();
    if (!raw) {
      process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`);
    } else {
      const payload = JSON.parse(raw);
      const toolName = payload?.toolCall?.name ?? '';
      const commandLine = payload?.toolCall?.args?.CommandLine ?? payload?.toolCall?.args?.command ?? '';
      const cwd = payload?.cwd ?? payload?.workspacePaths?.[0] ?? process.cwd();
      const result = toolName && toolName !== 'run_command'
        ? { decision: 'allow' }
        : evaluateCommand(commandLine, cwd);
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch {
    // Fail-open on malformed payloads so normal commands are never disrupted.
    process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`);
  }
}
