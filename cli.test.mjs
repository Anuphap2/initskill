import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  PROFILES,
  buildGeneratedFiles,
  diagnoseProject,
  discoverSkills,
  getCatalogue,
  getProfileSkills,
  planSkillSetup,
  resolveTarget,
  setGitCommitPolicy,
  writeSkillSetup,
} from './cli.mjs';
import { applyWritePlan, formatLineDiff, sha256 } from './file-safety.mjs';

const CLI = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const INSTALLER = fileURLToPath(new URL('./install.mjs', import.meta.url));
const UNINSTALLER = fileURLToPath(new URL('./uninstall.mjs', import.meta.url));
const SYNC = fileURLToPath(new URL('./sync-global-skills.mjs', import.meta.url));

function tempRoot(t, prefix = 'initskill-v2-test-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('bundled skills contain exactly 3 core workflow skills with progressive references', () => {
  const skills = discoverSkills();
  assert.deepEqual(skills.map((s) => s.name), ['eng-build', 'eng-review', 'eng-ship']);
  for (const skill of skills) {
    assert.ok(skill.description.length > 30);
    assert.ok(skill.extras.length >= 1, `${skill.name} should ship references/`);
    assert.doesNotMatch(skill.content, /^## Contract$/m, 'v2 skills must not have legacy boilerplate wrapper');
  }
  assert.deepEqual(PROFILES.core, ['eng-build', 'eng-review', 'eng-ship']);
});

test('getProfileSkills resolves v2 profiles and v1 compatibility aliases', () => {
  const skills = discoverSkills();
  assert.deepEqual(getProfileSkills(skills, 'core').map((s) => s.name), ['eng-build', 'eng-review', 'eng-ship']);
  assert.deepEqual(getProfileSkills(skills, 'general').map((s) => s.name), ['eng-build', 'eng-review', 'eng-ship']);
  assert.deepEqual(getProfileSkills(skills, 'minimal').map((s) => s.name), ['eng-build', 'eng-ship']);
  assert.deepEqual(getProfileSkills(skills, 'review').map((s) => s.name), ['eng-review']);
  assert.throws(() => getProfileSkills(skills, 'nonexistent'), /ไม่รู้จักชุดงาน/);
});

test('writeSkillSetup copies SKILL.md directly, includes references and Antigravity hooks, and passes doctor', (t) => {
  const root = tempRoot(t);
  const skills = getProfileSkills(discoverSkills(), 'core');
  writeSkillSetup(skills, root, { target: 'antigravity' });

  // Direct copy: zero boilerplate added
  const sourceBuild = readFileSync(fileURLToPath(new URL('./skills/eng-build/SKILL.md', import.meta.url)), 'utf8');
  const destBuild = readFileSync(join(root, '.agents', 'skills', 'eng-build', 'SKILL.md'), 'utf8');
  assert.equal(destBuild, sourceBuild);

  // References copied
  assert.equal(existsSync(join(root, '.agents', 'skills', 'eng-build', 'references', 'tdd-and-debugging.md')), true);
  assert.equal(existsSync(join(root, '.agents', 'skills', 'eng-review', 'references', 'security-owasp.md')), true);
  assert.equal(existsSync(join(root, '.agents', 'skills', 'eng-ship', 'references', 'skill-authoring.md')), true);

  // Hooks created and valid
  const hooksJson = JSON.parse(readFileSync(join(root, '.agents', 'hooks.json'), 'utf8'));
  assert.equal(hooksJson['initskill-git-guard'].enabled, true);
  assert.equal(existsSync(join(root, '.agents', 'hooks', 'git-guard.mjs')), true);

  // No legacy .agents/agents or .agents/rules bloat
  assert.equal(existsSync(join(root, '.agents', 'agents')), false);
  assert.equal(existsSync(join(root, '.agents', 'rules')), false);

  // Lean AGENTS.md under Antigravity 24 KB limit
  const agentsMd = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  assert.ok(Buffer.byteLength(agentsMd, 'utf8') < 4096);
  assert.match(agentsMd, /eng-build/);
  assert.match(agentsMd, /eng-review/);
  assert.match(agentsMd, /eng-ship/);

  // Doctor passes 100%
  const checks = diagnoseProject(root);
  assert.ok(checks.length >= 10);
  assert.equal(checks.every((c) => c.ok), true, JSON.stringify(checks, null, 2));
});

test('codex target and --no-hooks omit Antigravity hooks cleanly', (t) => {
  const codexRoot = tempRoot(t);
  const skills = getProfileSkills(discoverSkills(), 'core');
  writeSkillSetup(skills, codexRoot, { target: 'codex' });
  assert.equal(existsSync(join(codexRoot, '.agents', 'hooks.json')), false);
  assert.equal(diagnoseProject(codexRoot).every((c) => c.ok), true);

  const noHooksRoot = tempRoot(t);
  writeSkillSetup(skills, noHooksRoot, { target: 'antigravity', hooks: false });
  assert.equal(existsSync(join(noHooksRoot, '.agents', 'hooks.json')), false);
  assert.equal(diagnoseProject(noHooksRoot).every((c) => c.ok), true);
});

test('doctor detects broken reference links and broken hook scripts', (t) => {
  const root = tempRoot(t);
  const skills = getProfileSkills(discoverSkills(), 'core');
  writeSkillSetup(skills, root, { target: 'antigravity' });

  rmSync(join(root, '.agents', 'skills', 'eng-review', 'references', 'security-owasp.md'));
  const checksAfterRefDelete = diagnoseProject(root);
  assert.equal(checksAfterRefDelete.some((c) => c.path.includes('security-owasp.md') && !c.ok), true);

  rmSync(join(root, '.agents', 'hooks', 'git-guard.mjs'));
  const checksAfterHookDelete = diagnoseProject(root);
  assert.equal(checksAfterHookDelete.some((c) => c.path.endsWith('hooks.json') && !c.ok), true);
});

test('resolveTarget defaults to antigravity and respects env and saved config', (t) => {
  const root = tempRoot(t);
  assert.equal(resolveTarget(root, 'auto', {}), 'antigravity');
  assert.equal(resolveTarget(root, 'auto', { CODEX_THREAD_ID: 't1' }), 'codex');
  assert.equal(resolveTarget(root, 'auto', { TERM_PROGRAM: 'Antigravity' }), 'antigravity');

  mkdirSync(join(root, '.codex'), { recursive: true });
  assert.equal(resolveTarget(root, 'auto', {}), 'codex');

  mkdirSync(join(root, '.agents', 'project'), { recursive: true });
  writeFileSync(join(root, '.agents', 'project', 'agent-manager-config.json'), JSON.stringify({ target: 'both' }));
  assert.equal(resolveTarget(root, 'auto', {}), 'both');
});

test('preserves user content outside AGENTS.md managed markers and backs up conflicts on overwrite', (t) => {
  const root = tempRoot(t);
  const skills = getProfileSkills(discoverSkills(), 'minimal');
  writeFileSync(join(root, 'AGENTS.md'), '# My Team Notes\n\nKeep this section.\n');
  writeSkillSetup(skills, root, { conflictPolicy: 'overwrite' });

  const merged = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  assert.match(merged, /# My Team Notes/);
  assert.match(merged, /BEGIN LOCAL AGENT SKILL MANAGER/);

  // Modify a managed skill manually -> default error policy refuses overwrite
  const buildSkill = join(root, '.agents', 'skills', 'eng-build', 'SKILL.md');
  writeFileSync(buildSkill, `${readFileSync(buildSkill, 'utf8')}\n<!-- custom user note -->\n`);
  assert.throws(() => writeSkillSetup(skills, root, { conflictPolicy: 'error' }), /ไฟล์มีอยู่แล้ว|--on-conflict/);

  // Overwrite backs up original bytes
  const plan = planSkillSetup(skills, root, { conflictPolicy: 'overwrite' });
  const res = applyWritePlan(plan);
  assert.ok(res.backups.length >= 1);
  assert.match(readFileSync(res.backups[0], 'utf8'), /custom user note/);
});

test('setGitCommitPolicy updates config safely and preserves manifest hash', async (t) => {
  const root = tempRoot(t);
  writeSkillSetup(getProfileSkills(discoverSkills(), 'core'), root, { target: 'antigravity' });
  await setGitCommitPolicy(root, 'auto', { yes: true });
  const cfgPath = join(root, '.agents', 'project', 'agent-manager-config.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  assert.equal(cfg.git.commitPolicy, 'auto');
  const manifest = JSON.parse(readFileSync(join(root, '.agent-skill-manager.json'), 'utf8'));
  assert.equal(manifest.managedFiles['.agents/project/agent-manager-config.json'].sha256, sha256(readFileSync(cfgPath, 'utf8')));
});

test('CLI supports list, init, doctor, config, and skill commands in JSON mode', (t) => {
  const root = tempRoot(t);

  const list = spawnSync(process.execPath, [CLI, 'list', '--json'], { encoding: 'utf8' });
  assert.equal(list.status, 0, list.stderr);
  const catalogue = JSON.parse(list.stdout);
  assert.equal(catalogue.schemaVersion, 2);
  assert.equal(catalogue.skills.length, 3);

  const dry = spawnSync(process.execPath, [CLI, 'init', '--output-dir', root, '--profile', 'core', '--dry-run', '--json'], { encoding: 'utf8' });
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(JSON.parse(dry.stdout).dryRun, true);
  assert.equal(existsSync(join(root, 'AGENTS.md')), false);

  const init = spawnSync(process.execPath, [CLI, 'init', '--output-dir', root, '--profile', 'core', '--json'], { encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  assert.deepEqual(JSON.parse(init.stdout).skills, ['eng-build', 'eng-review', 'eng-ship']);

  const doctor = spawnSync(process.execPath, [CLI, 'doctor', '--output-dir', root, '--json'], { encoding: 'utf8' });
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.equal(JSON.parse(doctor.stdout).ok, true);

  const validate = spawnSync(process.execPath, [CLI, 'skill', 'validate', '--output-dir', root, '--json'], { encoding: 'utf8' });
  assert.equal(validate.status, 0, validate.stderr);
  assert.equal(JSON.parse(validate.stdout).ok, true);
  assert.equal(JSON.parse(validate.stdout).skills.length, 3);
});

test('sync-global-skills prunes legacy v1 skills, preserves unrelated skills, and copies 3 v2 packages', (t) => {
  const fakeGlobal = tempRoot(t, 'global-skills-test-');
  mkdirSync(join(fakeGlobal, 'core-no-assumptions'), { recursive: true });
  writeFileSync(join(fakeGlobal, 'core-no-assumptions', 'SKILL.md'), 'old');
  mkdirSync(join(fakeGlobal, 'initskill'), { recursive: true });
  writeFileSync(join(fakeGlobal, 'initskill', 'SKILL.md'), 'old cli');
  mkdirSync(join(fakeGlobal, 'swarm-router'), { recursive: true });
  writeFileSync(join(fakeGlobal, 'swarm-router', 'SKILL.md'), 'keep me');

  const dry = spawnSync(process.execPath, [SYNC, '--target-dir', fakeGlobal, '--dry-run'], { encoding: 'utf8' });
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(existsSync(join(fakeGlobal, 'core-no-assumptions')), true);

  const sync = spawnSync(process.execPath, [SYNC, '--target-dir', fakeGlobal], { encoding: 'utf8' });
  assert.equal(sync.status, 0, sync.stderr);
  assert.equal(existsSync(join(fakeGlobal, 'core-no-assumptions')), false);
  assert.equal(existsSync(join(fakeGlobal, 'initskill')), false);
  assert.equal(existsSync(join(fakeGlobal, 'swarm-router', 'SKILL.md')), true);
  assert.deepEqual(
    readdirSync(fakeGlobal).sort(),
    ['eng-build', 'eng-review', 'eng-ship', 'swarm-router'],
  );
  assert.equal(existsSync(join(fakeGlobal, 'eng-review', 'references', 'security-owasp.md')), true);
});

test('installer dry-run includes v2 skills and hooks, and formatLineDiff works', (t) => {
  const prefix = join(tempRoot(t), 'install-dest');
  const res = spawnSync(process.execPath, [INSTALLER, '--prefix', prefix, '--dry-run'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /skills\/eng-build\/SKILL\.md/);
  assert.match(res.stdout, /hooks\/git-guard\.mjs/);
  assert.match(res.stdout, /sync-global-skills\.mjs/);
  assert.equal(existsSync(prefix), false);

  const diff = formatLineDiff('a\nb\n', 'a\nc\n');
  assert.match(diff, /- b/);
  assert.match(diff, /\+ c/);
  assert.equal(buildGeneratedFiles(discoverSkills(), tempRoot(t)).length > 5, true);
  assert.equal(getCatalogue().skills.length, 3);
  assert.equal(existsSync(UNINSTALLER), true);
});
