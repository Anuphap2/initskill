#!/usr/bin/env node

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverSkills } from './cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LEGACY_V1_SKILLS = [
  'backend-mongodb-schema',
  'backend-nestjs-conventions',
  'cicd-pipeline-engineering',
  'core-language-strategy',
  'core-no-assumptions',
  'core-skill-authoring',
  'database-migration-safeguards',
  'developer-implementation',
  'devops-observability-health',
  'frontend-nextjs-app-router',
  'frontend-tailwind',
  'git-repository-workflow',
  'initskill',
  'loop-test-self-healing-test',
  'loop-test-tdd-cycle',
  'security-vulnerability-hardening',
  'team-engineering-team',
  'team-subagent-orchestration',
  'tester-qa-strategy',
];

function parseArgs(args) {
  const options = {
    dryRun: false,
    pruneLegacy: true,
    targetDir: join(homedir(), '.gemini', 'config', 'skills'),
  };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dry-run') options.dryRun = true;
    else if (args[i] === '--no-prune') options.pruneLegacy = false;
    else if (args[i] === '--target-dir') options.targetDir = args[++i];
    else throw new Error(`Unknown option: ${args[i]}`);
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
const targetSkillsDir = options.targetDir;
const skills = discoverSkills(join(__dirname, 'skills'));

console.log(`Target global skills dir: ${targetSkillsDir}`);
console.log(`Discovered ${skills.length} v2 skills: ${skills.map((s) => s.name).join(', ')}`);

const pruned = [];
if (options.pruneLegacy && existsSync(targetSkillsDir)) {
  for (const legacyName of LEGACY_V1_SKILLS) {
    const legacyDir = join(targetSkillsDir, legacyName);
    if (existsSync(legacyDir)) {
      pruned.push(legacyName);
      if (!options.dryRun) rmSync(legacyDir, { recursive: true, force: true });
      console.log(`[PRUNE] ${options.dryRun ? '(dry-run) ' : ''}${legacyName}`);
    }
  }
}

if (!options.dryRun && !existsSync(targetSkillsDir)) {
  mkdirSync(targetSkillsDir, { recursive: true });
}

for (const skill of skills) {
  const skillDir = join(targetSkillsDir, skill.name);
  if (!options.dryRun) {
    rmSync(skillDir, { recursive: true, force: true });
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, 'SKILL.md'), skill.content, 'utf8');
    for (const extra of skill.extras) {
      const dest = join(skillDir, ...extra.relativePath.split('/'));
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, extra.content, 'utf8');
    }
  }
  console.log(`[SYNC] ${options.dryRun ? '(dry-run) ' : ''}${skill.name} (SKILL.md + ${skill.extras.length} references)`);
}

console.log(
  `\n${options.dryRun ? 'Dry run complete' : 'Sync complete'}: pruned ${pruned.length} legacy v1 skills, synced ${skills.length} v2 skills.`,
);
