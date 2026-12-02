#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkbox, confirm, select } from '@inquirer/prompts';
import { createProjectSkill, validateProjectSkills } from './skills-manager.mjs';
import {
  applyWritePlan,
  backupExistingFile,
  createWritePlan,
  finalizeWritePlan,
  formatLineDiff,
  readProjectManifest,
  sha256,
  writeFileSafely,
} from './file-safety.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = join(ROOT, 'skills');
const HOOKS_DIR = join(ROOT, 'hooks');
const MANAGED_START = '<!-- BEGIN LOCAL AGENT SKILL MANAGER -->';
const MANAGED_END = '<!-- END LOCAL AGENT SKILL MANAGER -->';
const MANAGED_MARKERS = { start: MANAGED_START, end: MANAGED_END };
const PROJECT_CONFIG = join('.agents', 'project', 'agent-manager-config.json');
const TARGETS = ['antigravity', 'codex', 'both'];

export const PROFILES = {
  core: ['eng-build', 'eng-review', 'eng-ship'],
  minimal: ['eng-build', 'eng-ship'],
  review: ['eng-review'],
};

const PROFILE_ALIASES = {
  general: 'core',
  production: 'core',
  developer: 'minimal',
  delivery: 'minimal',
  tester: 'review',
};

const FRIENDLY_NAMES = {
  'eng-build': 'eng-build — พัฒนาโค้ด แก้บั๊ก และ TDD (Scope Lock + Evidence)',
  'eng-review': 'eng-review — รีวิวโค้ด QA ความปลอดภัย OWASP / DB Migration / Observability',
  'eng-ship': 'eng-ship — ตรวจ diff, Git Policy, CI/CD และจัดการโปรเจกต์สกิล',
};

function validateTarget(target) {
  if (!['auto', ...TARGETS].includes(target)) {
    throw new Error('--target ต้องเป็น auto, antigravity, codex หรือ both');
  }
}

function normalizeProfile(profile) {
  return PROFILE_ALIASES[profile] ?? profile;
}

function parseProjectConfig(content) {
  let config;
  try { config = JSON.parse(content); } catch { throw new Error(`${PROJECT_CONFIG} เป็น JSON ที่ไม่ถูกต้อง`); }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`${PROJECT_CONFIG} ต้องเป็น JSON object`);
  }
  if (config.git !== undefined && config.git !== null && (typeof config.git !== 'object' || Array.isArray(config.git))) {
    throw new Error(`${PROJECT_CONFIG}: git ต้องเป็น JSON object`);
  }
  return config;
}

export function resolveTarget(projectDir, requested = 'auto', env = process.env) {
  validateTarget(requested);
  if (requested !== 'auto') return requested;
  const configPath = join(projectDir, PROJECT_CONFIG);
  if (existsSync(configPath)) {
    const config = parseProjectConfig(readFileSync(configPath, 'utf8'));
    if (config.target !== undefined) {
      if (!TARGETS.includes(config.target)) throw new Error(`${PROJECT_CONFIG}: target ไม่ถูกต้อง`);
      return config.target;
    }
  }
  if (env.CODEX_THREAD_ID) return 'codex';
  if (/antigravity/i.test(env.TERM_PROGRAM ?? '')) return 'antigravity';
  const hasCodex = existsSync(join(projectDir, '.codex'));
  const hasAgents = existsSync(join(projectDir, '.agents'));
  if (hasCodex && !hasAgents) return 'codex';
  if (hasCodex && hasAgents) return 'both';
  return 'antigravity';
}

function parseFrontmatter(content) {
  const normalized = content.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  if (!normalized.startsWith('---\n')) return null;
  const end = normalized.indexOf('\n---', 4);
  if (end < 0) return null;
  const fields = {};
  for (const line of normalized.slice(4, end).split('\n')) {
    const match = line.match(/^([A-Za-z][A-Za-z0-9_-]*):\s*(.+?)\s*$/);
    if (!match) continue;
    const raw = match[2];
    if (raw.startsWith('"') && raw.endsWith('"')) {
      try { fields[match[1]] = JSON.parse(raw); continue; } catch { /* fall through */ }
    }
    fields[match[1]] = raw.replace(/^['"]|['"]$/g, '');
  }
  return fields;
}

function validFrontmatter(content, expectedName = null) {
  const fields = parseFrontmatter(content);
  return Boolean(
    fields?.name
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.name)
    && fields.description
    && (!expectedName || fields.name === expectedName),
  );
}

function walkExtras(dir, rootDir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkExtras(fullPath, rootDir));
    } else if (entry.isFile()) {
      const rel = relative(rootDir, fullPath).replaceAll('\\', '/');
      if (rel === 'SKILL.md') continue;
      results.push({ relativePath: rel, content: readFileSync(fullPath, 'utf8') });
    }
  }
  return results;
}

export function discoverSkills(skillsDir = SKILLS_DIR) {
  if (!existsSync(skillsDir)) return [];
  const skills = [];
  for (const entry of readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const skillDir = join(skillsDir, entry.name);
    const skillPath = join(skillDir, 'SKILL.md');
    if (!existsSync(skillPath)) continue;
    const content = readFileSync(skillPath, 'utf8');
    const fields = parseFrontmatter(content);
    if (!fields?.name || !fields?.description) {
      throw new Error(`Invalid SKILL.md frontmatter in ${skillPath}`);
    }
    if (fields.name !== entry.name) {
      throw new Error(`Skill name "${fields.name}" must match folder "${entry.name}" in ${skillPath}`);
    }
    const titleMatch = content.match(/^#\s+(.+?)\s*$/m);
    skills.push({
      name: fields.name,
      title: titleMatch?.[1] ?? fields.name,
      description: fields.description,
      path: skillPath,
      dir: skillDir,
      content,
      extras: walkExtras(skillDir, skillDir),
    });
  }
  return skills;
}

export function getProfileSkills(skills, profile = 'core') {
  const resolved = normalizeProfile(profile);
  if (!PROFILES[resolved]) throw new Error(`ไม่รู้จักชุดงาน: ${profile}`);
  const wanted = new Set(PROFILES[resolved]);
  return skills.filter((skill) => wanted.has(skill.name));
}

function selectSkillsByIds(skills, ids) {
  const wanted = new Set();
  for (const id of ids) {
    const match = skills.find((skill) => skill.name === id);
    if (!match) throw new Error(`ไม่รู้จัก skill: ${id} (ดู initskill list --json)`);
    wanted.add(match.name);
  }
  return skills.filter((skill) => wanted.has(skill.name));
}

export function getCatalogue(skillsDir = SKILLS_DIR) {
  const skills = discoverSkills(skillsDir);
  return {
    schemaVersion: 2,
    targets: ['auto', ...TARGETS],
    defaults: { target: 'auto', profile: 'core', hooks: true },
    profiles: Object.entries(PROFILES).map(([id, skillNames]) => ({ id, skills: skillNames })),
    skills: skills.map((skill) => ({
      name: skill.name,
      title: skill.title,
      description: skill.description,
      references: skill.extras.map((extra) => extra.relativePath),
    })),
  };
}

export function detectProject(projectDir = process.cwd()) {
  const markers = [
    ['package.json', 'Node.js / JavaScript / TypeScript'],
    ['pyproject.toml', 'Python'],
    ['requirements.txt', 'Python'],
    ['go.mod', 'Go'],
    ['Cargo.toml', 'Rust'],
    ['pom.xml', 'Java / Maven'],
    ['build.gradle', 'Java / Gradle'],
    ['Gemfile', 'Ruby'],
    ['composer.json', 'PHP'],
  ];
  const stacks = markers.filter(([file]) => existsSync(join(projectDir, file))).map(([, stack]) => stack);
  const packagePath = join(projectDir, 'package.json');
  let packageInfo = null;
  if (existsSync(packagePath)) {
    try { packageInfo = JSON.parse(readFileSync(packagePath, 'utf8')); } catch { packageInfo = null; }
  }
  const lockfiles = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb']
    .filter((file) => existsSync(join(projectDir, file)));
  return {
    stacks: [...new Set(stacks)],
    packageManager: lockfiles[0] ?? null,
    packageName: packageInfo?.name ?? null,
    scripts: packageInfo?.scripts ? Object.keys(packageInfo.scripts) : [],
  };
}

function compileProjectContext(projectDir) {
  const detected = detectProject(projectDir);
  return [
    '# Project Context',
    '',
    '<!-- Generated from repository signals. Update when architecture or scripts change. -->',
    '',
    '## Detected Signals',
    '',
    `- Stack: ${detected.stacks.length ? detected.stacks.join(', ') : 'none detected'}`,
    `- Package name: ${detected.packageName ?? 'not detected'}`,
    `- Lockfile: ${detected.packageManager ?? 'not detected'}`,
    `- Scripts: ${detected.scripts.length ? detected.scripts.join(', ') : 'none detected'}`,
    '',
    '## Notes',
    '',
    '- Treat detected signals as starting points; verify actual entry points before editing.',
    '- Keep durable decisions in `.agents/project/architecture.md` and shortcuts in `.agents/project/technical-debt.md`.',
    '',
  ].join('\n');
}

function compileArchitectureTemplate() {
  return [
    '# Architecture Notes',
    '',
    '<!-- Keep this file short and factual. Record decisions, not guesses. -->',
    '',
    '## System Boundaries & Entry Points',
    '',
    '- Primary components / services:',
    '- Module boundaries & entry points:',
    '- External dependencies / storage:',
    '- Critical contracts & invariants:',
    '',
    '## Decisions',
    '',
    '| Decision | Context | Trade-off | Date |',
    '| --- | --- | --- | --- |',
    '|  |  |  |  |',
    '',
  ].join('\n');
}

function compileTechnicalDebtTemplate() {
  return [
    '# Technical Debt Register',
    '',
    '<!-- Track deliberate and discovered debt. Remove entries when resolved. -->',
    '',
    '| ID | Debt | Impact | Trigger to revisit | Priority | Status |',
    '| --- | --- | --- | --- | --- | --- |',
    '| TD-001 |  |  |  |  | Open |',
    '',
  ].join('\n');
}

function compileHooksJson() {
  return `${JSON.stringify({
    'initskill-git-guard': {
      enabled: true,
      PreToolUse: [
        {
          matcher: 'run_command',
          hooks: [
            {
              type: 'command',
              command: 'node ./hooks/git-guard.mjs',
              timeout: 5,
            },
          ],
        },
      ],
    },
  }, null, 2)}\n`;
}

function compilePortableGuide(target, skills, hooksEnabled) {
  const skillLines = skills.map(
    (skill) => `- [${skill.name}](.agents/skills/${skill.name}/SKILL.md): ${skill.description}`,
  );
  return [
    MANAGED_START,
    '# Project Agent Guide',
    '',
    `<!-- initskill v2 | target: ${target} | hooks: ${hooksEnabled ? 'enabled' : 'disabled'} -->`,
    '',
    '## Working Agreement',
    '',
    '- Inspect existing repository files and conventions before changing code; ask when requirements or contracts are unclear.',
    '- Keep edits surgical and within declared scope; preserve unrelated behavior and user changes.',
    '- Verify with real test, lint, typecheck, or build command output before claiming completion.',
    '- Follow `.agents/project/agent-manager-config.json` for Git commits (default: `ask`). Never run `git add -A`, commit secrets, or push/reset/amend automatically.',
    '- Respond in natural Thai when the user communicates in Thai, preserving technical identifiers and commands.',
    '',
    '## Skills (Load On Demand)',
    '',
    'Read only the matching `SKILL.md` for the current task (and load files in its `references/` folder only when needed):',
    '',
    ...skillLines,
    '',
    '## Project Assets',
    '',
    '- Context: `.agents/project/project-context.md`',
    '- Architecture: `.agents/project/architecture.md`',
    '- Technical debt: `.agents/project/technical-debt.md`',
    '- Git policy config: `.agents/project/agent-manager-config.json`',
    ...(hooksEnabled ? ['- PreToolUse Git safety hook: `.agents/hooks.json`'] : []),
    '',
    MANAGED_END,
  ].join('\n');
}

export function buildGeneratedFiles(
  skills,
  outputDir = process.cwd(),
  { commitPolicy = null, target: requestedTarget = 'auto', hooks = null, hooksDir = HOOKS_DIR } = {},
) {
  if (!Array.isArray(skills) || skills.length === 0) throw new Error('เลือก skill อย่างน้อย 1 รายการ');
  if (commitPolicy && !['ask', 'auto', 'off'].includes(commitPolicy)) {
    throw new Error(`นโยบาย Git ไม่ถูกต้อง: ${commitPolicy}`);
  }

  const target = resolveTarget(outputDir, requestedTarget);
  const configPath = join(outputDir, PROJECT_CONFIG);
  const existingConfig = existsSync(configPath) ? parseProjectConfig(readFileSync(configPath, 'utf8')) : {};
  const hooksEnabled = hooks !== null ? Boolean(hooks) : (existingConfig.hooks ?? target !== 'codex');

  const configContent = `${JSON.stringify({
    ...existingConfig,
    schemaVersion: 2,
    target,
    hooks: hooksEnabled,
    git: { ...(existingConfig.git ?? {}), commitPolicy: commitPolicy ?? existingConfig.git?.commitPolicy ?? 'ask' },
  }, null, 2)}\n`;

  const commonFiles = [
    { relativePath: 'AGENTS.md', content: compilePortableGuide(target, skills, hooksEnabled), mergeManaged: true },
    { relativePath: join('.agents', 'project', 'project-context.md'), content: compileProjectContext(outputDir) },
    { relativePath: join('.agents', 'project', 'architecture.md'), content: compileArchitectureTemplate(), preserveIfExists: true },
    { relativePath: join('.agents', 'project', 'technical-debt.md'), content: compileTechnicalDebtTemplate(), preserveIfExists: true },
    { relativePath: PROJECT_CONFIG, content: configContent },
  ];

  const skillFiles = skills.flatMap((skill) => [
    {
      relativePath: join('.agents', 'skills', skill.name, 'SKILL.md'),
      content: skill.content,
    },
    ...skill.extras.map((extra) => ({
      relativePath: join('.agents', 'skills', skill.name, ...extra.relativePath.split('/')),
      content: extra.content,
    })),
  ]);

  const hookFiles = [];
  if (hooksEnabled && target !== 'codex') {
    const guardSource = join(hooksDir, 'git-guard.mjs');
    if (!existsSync(guardSource)) throw new Error(`ไม่พบไฟล์ hook ต้นฉบับ: ${guardSource}`);
    hookFiles.push(
      { relativePath: join('.agents', 'hooks.json'), content: compileHooksJson() },
      { relativePath: join('.agents', 'hooks', 'git-guard.mjs'), content: readFileSync(guardSource, 'utf8') },
    );
  }

  return [...commonFiles, ...skillFiles, ...hookFiles];
}

export function planSkillSetup(skills, outputDir = process.cwd(), options = {}) {
  const files = buildGeneratedFiles(skills, outputDir, options);
  return createWritePlan({
    root: outputDir,
    files,
    mode: 'skill',
    managedMarkers: MANAGED_MARKERS,
    conflictPolicy: options.conflictPolicy ?? 'prompt',
  });
}

export function writeSkillSetup(skills, outputDir = process.cwd(), options = {}) {
  const plan = planSkillSetup(skills, outputDir, {
    ...options,
    conflictPolicy: options.conflictPolicy ?? 'error',
  });
  if (plan.entries.some((entry) => entry.action === 'conflict')) {
    throw new Error('ไฟล์ชนกัน ต้องเลือกนโยบายก่อนเขียน');
  }
  applyWritePlan(plan, { dryRun: options.dryRun ?? false });
  return plan.entries.map((entry) => join(outputDir, entry.relativePath));
}

function validateHooksJson(projectDir, content) {
  let parsed;
  try { parsed = JSON.parse(content); } catch { return false; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  for (const spec of Object.values(parsed)) {
    if (!spec || typeof spec !== 'object') return false;
    for (const eventKey of ['PreToolUse', 'PostToolUse']) {
      if (!Array.isArray(spec[eventKey])) continue;
      for (const group of spec[eventKey]) {
        if (!Array.isArray(group?.hooks)) return false;
        for (const handler of group.hooks) {
          if (typeof handler?.command !== 'string' || !handler.command.trim()) return false;
          const match = handler.command.match(/(?:^|\s)(\.\/[^\s"']+)/);
          if (match) {
            const resolvedScript = resolve(projectDir, '.agents', match[1]);
            if (!existsSync(resolvedScript)) return false;
          }
        }
      }
    }
  }
  return true;
}

export function diagnoseProject(projectDir = process.cwd(), requestedTarget = 'auto') {
  validateTarget(requestedTarget);
  const checks = [];
  const checkFile = (relativePath, predicate = () => true, { optional = false } = {}) => {
    const fullPath = join(projectDir, relativePath);
    const exists = existsSync(fullPath);
    const ok = exists ? Boolean(predicate(readFileSync(fullPath, 'utf8'))) : optional;
    checks.push({ path: relativePath, ok, optional });
  };

  checkFile('AGENTS.md', (content) => content.trim().length > 0 && Buffer.byteLength(content, 'utf8') < 24000);
  checkFile(join('.agents', 'project', 'project-context.md'), (content) => content.trim().length > 0);
  checkFile(join('.agents', 'project', 'architecture.md'), (content) => content.trim().length > 0);
  checkFile(join('.agents', 'project', 'technical-debt.md'), (content) => content.trim().length > 0);
  checkFile(PROJECT_CONFIG, (content) => {
    try {
      const cfg = parseProjectConfig(content);
      return ['ask', 'auto', 'off'].includes(cfg?.git?.commitPolicy)
        && (cfg.target === undefined || TARGETS.includes(cfg.target));
    } catch { return false; }
  }, { optional: true });

  const validatedSkills = validateProjectSkills(projectDir);
  if (validatedSkills.length === 0) {
    checks.push({ path: join('.agents', 'skills', '*', 'SKILL.md'), ok: false, optional: false });
  } else {
    for (const record of validatedSkills) {
      const rel = relative(projectDir, record.path);
      checks.push({ path: rel, ok: record.ok, optional: false });
      if (record.ok && existsSync(record.path)) {
        const body = readFileSync(record.path, 'utf8');
        const skillDir = dirname(record.path);
        for (const match of body.matchAll(/\]\((\.\/(?:references|scripts|resources|examples)\/[^)\s]+)\)/g)) {
          const refFull = resolve(skillDir, match[1]);
          const refRel = relative(projectDir, refFull);
          if (!checks.some((item) => item.path === refRel)) {
            checks.push({ path: refRel, ok: existsSync(refFull), optional: false });
          }
        }
      }
    }
  }

  const guidePath = join(projectDir, 'AGENTS.md');
  if (existsSync(guidePath)) {
    const guide = readFileSync(guidePath, 'utf8');
    for (const match of guide.matchAll(/\]\((\.agents\/skills\/[a-z0-9-]+\/SKILL\.md)\)/g)) {
      const targetRel = match[1].replaceAll('/', join('a', 'b').slice(1, 2));
      if (!checks.some((item) => item.path.replaceAll('\\', '/') === match[1])) {
        checkFile(targetRel, (content) => validFrontmatter(content));
      }
    }
  }

  const hooksPath = join(projectDir, '.agents', 'hooks.json');
  if (existsSync(hooksPath)) {
    checkFile(join('.agents', 'hooks.json'), (content) => validateHooksJson(projectDir, content));
  }

  if (existsSync(join(projectDir, '.agent-skill-manager.json'))) {
    let manifest = null;
    try { manifest = readProjectManifest(projectDir); } catch { manifest = null; }
    checks.push({ path: '.agent-skill-manager.json', ok: manifest !== null, optional: false });
  }

  return checks;
}

export function runDoctor(projectDir = process.cwd(), { target = 'auto', json = false } = {}) {
  const checks = diagnoseProject(projectDir, target);
  const failed = checks.filter((check) => !check.ok);
  if (json) {
    console.log(JSON.stringify({ ok: failed.length === 0, target, checks }, null, 2));
  } else {
    for (const check of checks) console.log(`${check.ok ? 'ผ่าน' : 'ไม่ผ่าน'}: ${check.path}`);
    if (failed.length > 0) console.log(`\nตรวจพบ ${failed.length} รายการที่ต้องแก้ไข`);
    else console.log(`\nโครงสร้าง Skill พร้อมใช้งาน (${checks.length} รายการ)`);
  }
  if (failed.length > 0) process.exitCode = 1;
  return failed.length === 0;
}

function actionLabel(action) {
  return ({
    create: 'สร้างใหม่',
    update: 'อัปเดตไฟล์ที่จัดการได้',
    overwrite: 'เขียนทับ (สำรองไฟล์เดิม)',
    unchanged: 'เหมือนเดิม',
    preserve: 'เก็บไฟล์เดิมตามนโยบาย',
    keep: 'เก็บไฟล์เดิม (ข้ามรายการนี้)',
    conflict: 'พบไฟล์ชนกัน',
  })[action] ?? action;
}

export function printWritePlan(plan) {
  finalizeWritePlan(plan);
  console.log('\nแผนการเปลี่ยนแปลง:');
  for (const entry of plan.entries) {
    console.log(`\n${actionLabel(entry.action)}: ${entry.key}`);
    if (entry.existing !== null && entry.content !== entry.existing && entry.action !== 'preserve') {
      console.log(formatLineDiff(entry.existing, entry.content));
    }
  }
  if (plan.manifestChanged) console.log('\nอัปเดต manifest: .agent-skill-manager.json');
}

async function resolveInteractiveConflicts(plan) {
  for (const entry of plan.entries.filter((item) => item.action === 'conflict')) {
    const choice = await select({
      message: `เลือกการจัดการไฟล์ ${entry.key}`,
      choices: [
        { name: 'อัปเดตเป็นเวอร์ชันที่สร้าง (สำรองไฟล์เดิมก่อน)', value: 'overwrite' },
        { name: 'เก็บไฟล์เดิมและข้ามรายการนี้', value: 'keep' },
        { name: 'ยกเลิกทั้งหมด', value: 'cancel' },
      ],
    });
    if (choice === 'cancel') {
      const error = new Error('ยกเลิกโดยผู้ใช้');
      error.name = 'UserCancelledError';
      throw error;
    }
    entry.action = choice;
  }
  finalizeWritePlan(plan);
}

function validateCommitPolicy(policy) {
  if (!['ask', 'auto', 'off'].includes(policy)) throw new Error('ค่า commit policy ต้องเป็น ask, auto หรือ off');
  return policy;
}

export async function setGitCommitPolicy(projectDir, policy, { yes = false, dryRun = false } = {}) {
  validateCommitPolicy(policy);
  const path = join(projectDir, PROJECT_CONFIG);
  let existing = null;
  if (existsSync(path)) existing = parseProjectConfig(readFileSync(path, 'utf8'));
  const oldPolicy = existing?.git?.commitPolicy ?? 'ask (ค่าเริ่มต้น)';
  console.log(`นโยบาย Git ปัจจุบัน: ${oldPolicy}`);
  console.log(`นโยบายใหม่: ${policy}`);
  if (oldPolicy === policy) {
    console.log('นโยบายนี้ถูกตั้งไว้แล้ว');
    return true;
  }
  if (dryRun) return false;
  if (!yes) {
    const accepted = await confirm({ message: 'บันทึกการเปลี่ยนแปลงนี้หรือไม่?', default: false });
    if (!accepted) return false;
  }
  const manifest = existsSync(join(projectDir, '.agent-skill-manager.json'))
    ? readProjectManifest(projectDir)
    : null;
  if (existing && existsSync(path)) backupExistingFile(projectDir, PROJECT_CONFIG, readFileSync(path, 'utf8'));
  const updated = { ...(existing ?? {}), git: { ...(existing?.git ?? {}), commitPolicy: policy } };
  const content = `${JSON.stringify(updated, null, 2)}\n`;
  writeFileSafely(projectDir, PROJECT_CONFIG, content);
  const configKey = PROJECT_CONFIG.replaceAll('\\', '/');
  if (manifest?.managedFiles?.[configKey]) {
    manifest.managedFiles[configKey] = { sha256: sha256(content) };
    writeFileSafely(projectDir, '.agent-skill-manager.json', `${JSON.stringify(manifest, null, 2)}\n`);
  }
  console.log(`บันทึกแล้ว: ${PROJECT_CONFIG}`);
  return true;
}

export async function runInteractive({
  skillsDir = SKILLS_DIR,
  outputDir = process.cwd(),
  profile: requestedProfile = null,
  dryRun = false,
  nonInteractive = false,
  conflictPolicy = null,
  commitPolicy = null,
  target: requestedTarget = null,
  skillIds = null,
  hooks = null,
  json = false,
} = {}) {
  const skills = discoverSkills(skillsDir);
  if (skills.length === 0) {
    console.error(`ไม่พบ Skill package (*/SKILL.md) ใน ${skillsDir}`);
    process.exitCode = 1;
    return [];
  }

  const interactiveTerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (json) nonInteractive = true;

  const target = resolveTarget(outputDir, requestedTarget ?? (interactiveTerminal && !nonInteractive ? await select({
    message: 'ใช้กับ AI ตัวไหน',
    default: resolveTarget(outputDir),
    choices: [
      { name: 'Google Antigravity (แนะนำ) — Skills + PreToolUse Git Hook', value: 'antigravity' },
      { name: 'Antigravity + Codex — ใช้ร่วมกัน', value: 'both' },
      { name: 'Codex — AGENTS.md + .agents/skills/', value: 'codex' },
      { name: 'อัตโนมัติ — ตรวจจากโปรเจกต์ปัจจุบัน', value: 'auto' },
    ],
  }) : 'auto'));

  let selected;
  if (skillIds) {
    selected = selectSkillsByIds(skills, skillIds);
    nonInteractive = true;
  } else if (nonInteractive || !interactiveTerminal) {
    const profile = requestedProfile ?? 'core';
    if (profile === 'custom') throw new Error('โหมด --non-interactive ไม่รองรับ --profile custom ให้ใช้ --skills แทน');
    selected = getProfileSkills(skills, profile);
    if (!nonInteractive) {
      console.log(`ไม่พบ interactive terminal: ใช้ profile ${profile} สำหรับ ${target}`);
      nonInteractive = true;
    }
  } else {
    const profile = requestedProfile ?? await select({
      message: 'เลือกชุด Skill ที่ต้องการติดตั้ง',
      choices: [
        { name: 'core (แนะนำ) — ครบ 3 ตัว: eng-build, eng-review, eng-ship', value: 'core' },
        { name: 'minimal — eng-build + eng-ship', value: 'minimal' },
        { name: 'review — eng-review เท่านั้น (Read-only audit)', value: 'review' },
        { name: 'custom — เลือกเอง', value: 'custom' },
      ],
    });
    if (profile === 'custom') {
      const picked = await checkbox({
        message: 'เลือก Skill (Space เลือก, Enter ยืนยัน)',
        choices: skills.map((skill) => ({ name: FRIENDLY_NAMES[skill.name] ?? `${skill.name} — ${skill.description}`, value: skill.name })),
        required: true,
      });
      selected = skills.filter((skill) => picked.includes(skill.name));
    } else {
      selected = getProfileSkills(skills, profile);
    }
  }

  const policy = conflictPolicy ?? (nonInteractive ? 'error' : 'prompt');
  const plan = planSkillSetup(selected, outputDir, {
    conflictPolicy: policy,
    commitPolicy,
    target,
    hooks,
  });

  if (!json) {
    console.log(`Target: ${target} | Skills: ${selected.map((s) => s.name).join(', ')}`);
    printWritePlan(plan);
  }
  if (policy === 'prompt') await resolveInteractiveConflicts(plan);
  finalizeWritePlan(plan);

  const changes = plan.entries.some((entry) => ['create', 'update', 'overwrite'].includes(entry.action)) || plan.manifestChanged;
  if (!dryRun && changes && !nonInteractive) {
    const accepted = await confirm({ message: 'ดำเนินการตามแผนนี้หรือไม่?', default: true });
    if (!accepted) {
      console.log('ยกเลิกแล้ว ไม่มีไฟล์ถูกเปลี่ยนแปลง');
      return [];
    }
  }

  const result = applyWritePlan(plan, { dryRun });
  if (json) {
    console.log(JSON.stringify({
      ok: true,
      target,
      dryRun,
      skills: selected.map((s) => s.name),
      written: result.written,
      backups: result.backups.map((path) => relative(outputDir, path).replaceAll('\\', '/')),
      files: plan.entries.map((entry) => ({ path: entry.key, action: entry.action })),
    }, null, 2));
  } else if (dryRun) {
    console.log('\nDry run: ไม่มีการเขียนไฟล์');
  } else {
    const skipped = plan.entries.filter((entry) => ['keep', 'preserve'].includes(entry.action)).length;
    console.log(`\nเสร็จแล้ว: เขียน ${result.written.length} ไฟล์${skipped ? `, ข้าม/เก็บของเดิม ${skipped} ไฟล์` : ''}`);
    if (result.backups.length) console.log(`สำรองไฟล์เดิมไว้ที่: ${relative(outputDir, dirname(result.backups[0]))}`);
  }
  return plan.entries.map((entry) => join(outputDir, entry.relativePath));
}

const HELP_TEXT = `initskill v2 — Antigravity-First Local Agent Skill Manager

Usage:
  initskill [init options]
  initskill init [options]
  initskill list [--json] [--skills-dir <path>]
  initskill doctor [--target auto|antigravity|codex|both] [--json]
  initskill config git-policy [ask|auto|off] [--yes] [--dry-run]
  initskill skill list|validate [--json]
  initskill skill inspect <name> [--json]
  initskill skill create <name> --description <text> [--from-file <SKILL.md>] [--json] [--dry-run]
  initskill skill update <name> --from-file <SKILL.md> --expected-hash <sha256> [--json] [--dry-run]
  initskill --version

Init options:
  --target auto|antigravity|codex|both
                              AI host (default: auto -> antigravity)
  --profile core|minimal|review|custom
                              Skill profile (default: core = 3 core skills)
  --skills <name,name>        Select specific skill names (alias: --rules)
  --hooks / --no-hooks        Enable/disable Antigravity PreToolUse Git guard hook (default: on for antigravity/both)
  --skills-dir <path>         Custom skill library directory
  --output-dir <path>         Target workspace directory (default: cwd)
  --dry-run                   Preview plan without writing files
  --non-interactive           Run without prompts (default profile: core)
  --json                      Machine-readable JSON output
  --on-conflict keep|overwrite|error
                              Conflict policy (headless default: error; overwrite backs up originals)
  --commit-policy ask|auto|off
                              Initial project Git commit policy
  -h, --help                  Show help
  -v, --version               Show version
`;

function parseCliArgs(args) {
  const commandNames = new Set(['init', 'list', 'skill', 'doctor', 'config', 'help', 'version']);
  let command = 'init';
  let index = 0;
  if (args[0] && !args[0].startsWith('-') && commandNames.has(args[0])) {
    command = args[0];
    index = 1;
  }
  const options = { _: [] };
  while (index < args.length) {
    const token = args[index++];
    if (token === '-h' || token === '--help') { options.help = true; continue; }
    if (token === '-v' || token === '--version') { options.version = true; continue; }
    if (token === '--dry-run') { options.dryRun = true; continue; }
    if (token === '--non-interactive') { options.nonInteractive = true; continue; }
    if (token === '--json') { options.json = true; continue; }
    if (token === '--yes') { options.yes = true; continue; }
    if (token === '--hooks') { options.hooks = true; continue; }
    if (token === '--no-hooks') { options.hooks = false; continue; }
    if (!token.startsWith('--')) { options._.push(token); continue; }
    const [rawName, inlineValue] = token.slice(2).split(/=(.*)/s, 2);
    const key = rawName.replaceAll('-', '');
    if (!['profile', 'skillsdir', 'outputdir', 'onconflict', 'commitpolicy', 'target', 'skills', 'rules', 'description', 'fromfile', 'expectedhash'].includes(key)) {
      throw new Error(`ไม่รู้จัก option: --${rawName}`);
    }
    const value = inlineValue ?? args[index++];
    if (!value || value.startsWith('--')) throw new Error(`ขาดค่าของ ${token}`);
    options[key] = value;
  }
  return { command, options };
}

function showVersion() {
  const packageInfo = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  console.log(packageInfo.version);
}

async function main(args) {
  if (Number(process.versions.node.split('.')[0]) < 20) {
    throw new Error(`ต้องใช้ Node.js 20 ขึ้นไป (ปัจจุบัน ${process.versions.node})`);
  }
  const { command, options } = parseCliArgs(args);
  if (options.help || command === 'help') { console.log(HELP_TEXT); return; }
  if (options.version || command === 'version') { showVersion(); return; }
  const outputDir = resolve(options.outputdir ?? process.cwd());
  if (options.target) validateTarget(options.target);

  if (command === 'skill') {
    const [action, name, ...extra] = options._;
    if (extra.length || !['list', 'inspect', 'create', 'update', 'validate'].includes(action)) {
      throw new Error('ใช้: initskill skill list|inspect|create|update|validate (ดู --help)');
    }
    if (['list', 'validate'].includes(action)) {
      if (name) throw new Error(`${action} ไม่รองรับชื่อ Skill`);
      const skills = validateProjectSkills(outputDir);
      const ok = skills.every((skill) => skill.ok);
      if (options.json) console.log(JSON.stringify({ ok, skills }, null, 2));
      else for (const skill of skills) console.log(`${skill.ok ? 'ผ่าน' : 'ไม่ผ่าน'}: ${skill.path}${skill.errors.length ? ` — ${skill.errors.join('; ')}` : ''}`);
      if (!ok) process.exitCode = 1;
      return;
    }
    if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64) {
      throw new Error('ระบุชื่อ Skill เป็น lowercase-name ไม่เกิน 64 ตัวอักษร');
    }
    if (action === 'inspect') {
      const path = join(outputDir, '.agents', 'skills', name, 'SKILL.md');
      const skill = validateProjectSkills(outputDir).find((item) => item.path === path);
      if (!skill) throw new Error(`ไม่พบ Skill: ${name}`);
      if (options.json) console.log(JSON.stringify(skill, null, 2));
      else console.log(`${skill.path}\nSHA256: ${skill.hash ?? 'invalid'}\n${skill.description ?? skill.errors.join('; ')}`);
      if (!skill.ok) process.exitCode = 1;
      return;
    }
    if (action === 'update' && (!options.fromfile || !options.expectedhash)) {
      throw new Error('update ต้องระบุ --from-file และ --expected-hash จากเวอร์ชันที่อ่านก่อนแก้');
    }
    if (action === 'create' && options.expectedhash) {
      throw new Error('create ไม่ใช้ --expected-hash; ถ้าต้องการแก้ของเดิมให้ใช้ update');
    }
    if (!options.fromfile && !options.description) {
      throw new Error('create ต้องระบุ --description หรือ --from-file');
    }
    const result = createProjectSkill({
      projectDir: outputDir,
      name,
      description: options.description ?? 'Imported project-local skill.',
      ...(options.fromfile ? { sourceFile: resolve(options.fromfile) } : {}),
      ...(options.expectedhash ? { expectedHash: options.expectedhash } : {}),
      dryRun: options.dryRun ?? false,
      overwrite: action === 'update',
    });
    const output = { ok: true, action, draft: !options.fromfile, ...result };
    if (options.json) console.log(JSON.stringify(output, null, 2));
    else console.log(`${result.dryRun ? 'Dry run' : 'เสร็จแล้ว'}: ${result.path}${output.draft ? '\nเป็นโครงร่าง ต้องเพิ่มขั้นตอนเฉพาะงานและทดสอบก่อนใช้' : ''}${result.backup ? `\nสำรอง: ${result.backup}` : ''}`);
    return;
  }

  if (command === 'list') {
    if (options._.length) throw new Error(`list ไม่รองรับ argument: ${options._.join(' ')}`);
    const catalogue = getCatalogue(resolve(options.skillsdir ?? SKILLS_DIR));
    if (options.json) {
      console.log(JSON.stringify(catalogue, null, 2));
    } else {
      console.log('Targets: auto, antigravity, codex, both\nProfiles: core, minimal, review\n');
      for (const skill of catalogue.skills) {
        console.log(`${skill.name}\n  ${skill.description}`);
        if (skill.references.length) console.log(`  references: ${skill.references.join(', ')}`);
        console.log();
      }
    }
    return;
  }

  if (command === 'doctor') {
    if (options._.length) throw new Error(`doctor ไม่รองรับ argument: ${options._.join(' ')}`);
    runDoctor(outputDir, { target: options.target ?? 'auto', json: options.json });
    return;
  }

  if (command === 'config') {
    if (options._[0] !== 'git-policy') throw new Error('ใช้: initskill config git-policy [ask|auto|off]');
    const policy = options._[1];
    if (!policy) {
      const path = join(outputDir, PROJECT_CONFIG);
      const value = existsSync(path) ? parseProjectConfig(readFileSync(path, 'utf8'))?.git?.commitPolicy ?? 'ask' : 'ask';
      console.log(`Git commit policy: ${value}`);
      return;
    }
    await setGitCommitPolicy(outputDir, policy, { yes: options.yes, dryRun: options.dryRun });
    return;
  }

  if (command !== 'init') throw new Error(`ไม่รู้จักคำสั่ง: ${command}`);
  if (options._.length) throw new Error(`ไม่รู้จักคำสั่งหรือ argument: ${options._.join(' ')}`);
  const validProfiles = new Set([...Object.keys(PROFILES), ...Object.keys(PROFILE_ALIASES), 'custom']);
  if (options.profile && !validProfiles.has(options.profile)) {
    throw new Error('--profile ต้องเป็น core, minimal, review หรือ custom');
  }
  const rawSkills = options.skills ?? options.rules;
  if (rawSkills && options.profile) throw new Error('เลือก --skills หรือ --profile อย่างใดอย่างหนึ่ง');
  const skillIds = rawSkills?.split(',').map((id) => id.trim()).filter(Boolean) ?? null;
  if (skillIds && !skillIds.length) throw new Error('--skills ต้องระบุอย่างน้อย 1 รายการ');
  if (options.commitpolicy) validateCommitPolicy(options.commitpolicy);
  if (options.onconflict && !['keep', 'overwrite', 'error'].includes(options.onconflict)) {
    throw new Error('--on-conflict ต้องเป็น keep, overwrite หรือ error');
  }

  await runInteractive({
    skillsDir: resolve(options.skillsdir ?? SKILLS_DIR),
    outputDir,
    profile: options.profile ?? null,
    dryRun: options.dryRun ?? false,
    nonInteractive: options.nonInteractive ?? false,
    conflictPolicy: options.onconflict ?? null,
    commitPolicy: options.commitpolicy ?? null,
    target: options.target ?? null,
    skillIds,
    hooks: options.hooks ?? null,
    json: options.json ?? false,
  });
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
  main(process.argv.slice(2)).catch((error) => {
    if (error.name === 'ExitPromptError' || error.name === 'UserCancelledError') {
      console.log('\nยกเลิกการทำงาน');
      process.exitCode = 130;
    } else {
      if (process.argv.includes('--json')) console.log(JSON.stringify({ ok: false, error: error.message }));
      else console.error(`ผิดพลาด: ${error.message}`);
      process.exitCode = error.message.startsWith('ไฟล์มีอยู่แล้ว') ? 3 : 1;
    }
  });
}
