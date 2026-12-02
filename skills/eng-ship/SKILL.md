---
name: eng-ship
description: "Verify Git diffs, enforce project Git commit policy and secret hygiene, repair CI/CD pipelines, or safely create/update project-local skills via initskill. Use when committing, releasing, fixing pipelines, or managing .agents/skills; do not use for feature coding."
---

# Engineering Ship (`eng-ship`)

Keep releases, Git history, CI/CD pipelines, and project-local agent skills clean, reversible, and policy-compliant.

## 1. Git Commit & Diff Gate

1. Check `git status` and compare against the pre-task baseline; never overwrite or sweep unrelated uncommitted user changes.
2. Read `.agents/project/agent-manager-config.json` (`git.commitPolicy`):
   - `ask` *(or missing)*: summarize staged/target files and ask for approval before committing.
   - `auto`: create a **local** checkpoint commit only after all required checks pass and baseline changes are excluded.
   - `off`: do not create commits.
3. Stage only explicit task file paths (`git add <file1> <file2>`). Never run `git add -A`, `git reset --hard`, `git commit --amend`, force-push, or auto-merge/push without explicit user instruction.
4. Inspect `git diff --cached` before committing: verify zero secrets (`.env`, keys, tokens), zero build artifacts, and zero unresolved test failures.
5. Report commit hash, files included, and final `git status`.

## 2. On-Demand Runbooks (Load Only When Needed)

- CI/CD workflows, release hygiene, rollback planning -> [git-and-cicd.md](./references/git-and-cicd.md)
- Managing workspace config or authoring project-local skills with `initskill` -> [skill-authoring.md](./references/skill-authoring.md)

## 3. Handoff & Verification

- Never claim CI, release, or skill validation succeeded without actual command output.
- Keep project decisions and follow-up debt updated in `.agents/project/architecture.md` and `.agents/project/technical-debt.md` rather than chat history only.
