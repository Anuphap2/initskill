import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { evaluateCommand } from './hooks/git-guard.mjs';

const HOOK = fileURLToPath(new URL('./hooks/git-guard.mjs', import.meta.url));

function tempProject(t, commitPolicy = null) {
  const root = mkdtempSync(join(tmpdir(), 'git-guard-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (commitPolicy !== null) {
    const cfgDir = join(root, '.agents', 'project');
    mkdirSync(cfgDir, { recursive: true });
    writeFileSync(join(cfgDir, 'agent-manager-config.json'), JSON.stringify({ git: { commitPolicy } }));
  }
  return root;
}

test('allows ordinary non-git commands and read-only git commands', (t) => {
  const root = tempProject(t, 'ask');
  for (const cmd of [
    'npm test',
    'node cli.mjs doctor --json',
    'git status',
    'git diff --cached',
    'git log -n 10 --oneline',
    'git push origin main',
    'git add src/app.js README.md',
    'git add .env.example',
    'git clean -nd',
    'echo "git push --force && git reset --hard"',
    'grep -r "git add -A" src/',
  ]) {
    const res = evaluateCommand(cmd, root);
    assert.equal(res.decision, 'allow', `Expected allow for: ${cmd}`);
  }
});

test('denies destructive git commands', (t) => {
  const root = tempProject(t, 'auto');
  for (const cmd of [
    'git push --force',
    'git push -f origin main',
    'git -C repo push origin main --force',
    'git reset --hard HEAD~1',
    'git clean -fd',
    'git clean -fdx',
    'git commit --amend -m "rewrite"',
    'npm test && git reset --hard',
  ]) {
    const res = evaluateCommand(cmd, root);
    assert.equal(res.decision, 'deny', `Expected deny for: ${cmd}`);
    assert.ok(res.reason?.length > 10);
  }
});

test('asks before git push --force-with-lease', (t) => {
  const root = tempProject(t, 'auto');
  const res = evaluateCommand('git push --force-with-lease origin feature', root);
  assert.equal(res.decision, 'ask');
});

test('denies broad git add and secret file staging', (t) => {
  const root = tempProject(t, 'auto');
  for (const cmd of [
    'git add -A',
    'git add --all',
    'git add .',
    'git add ./',
    'git add .env',
    'git add .env.production',
    'git add config/server.key',
    'git add certs/private.pem',
    'git add credentials.json',
    'git add -- .env',
  ]) {
    const res = evaluateCommand(cmd, root);
    assert.equal(res.decision, 'deny', `Expected deny for: ${cmd}`);
  }
});

test('respects project git.commitPolicy for git commit without false positives on commit message', (t) => {
  const askDir = tempProject(t, 'ask');
  const autoDir = tempProject(t, 'auto');
  const offDir = tempProject(t, 'off');
  const missingDir = tempProject(t, null);

  const commitCmd = 'git commit -m "fix: block git add -A and git push --force"';
  assert.equal(evaluateCommand(commitCmd, askDir).decision, 'ask');
  assert.equal(evaluateCommand(commitCmd, missingDir).decision, 'ask');
  assert.equal(evaluateCommand(commitCmd, autoDir).decision, 'allow');
  assert.equal(evaluateCommand(commitCmd, offDir).decision, 'deny');
});

test('subprocess stdin/stdout hook contract returns valid JSON and fails open on malformed input', (t) => {
  const root = tempProject(t, 'ask');

  const denied = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({
      toolCall: { name: 'run_command', args: { CommandLine: 'git push --force' } },
      cwd: root,
    }),
    encoding: 'utf8',
  });
  assert.equal(denied.status, 0, denied.stderr);
  assert.equal(JSON.parse(denied.stdout).decision, 'deny');

  const nonCommand = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({
      toolCall: { name: 'read_file', args: { Path: '.env' } },
      cwd: root,
    }),
    encoding: 'utf8',
  });
  assert.equal(nonCommand.status, 0);
  assert.equal(JSON.parse(nonCommand.stdout).decision, 'allow');

  const malformed = spawnSync(process.execPath, [HOOK], {
    input: '{not valid json',
    encoding: 'utf8',
  });
  assert.equal(malformed.status, 0);
  assert.equal(JSON.parse(malformed.stdout).decision, 'allow');
});
