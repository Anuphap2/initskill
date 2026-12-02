# Git History & CI/CD Pipeline Runbook

Load this reference when preparing releases, splitting commits, or creating/repairing CI/CD workflows.

## Commit & Release Hygiene

- One logical concern per commit; separate refactors, behavior changes, and config migrations when combining them makes review or rollback hard.
- Use intent-revealing commit prefixes matching the repo (`feat:`, `fix:`, `test:`, `ci:`, `docs:`, `chore:`).
- Treat local checkpoint commits as reversible history — never push, tag, or publish externally unless explicitly requested.

## CI/CD Pipeline Standards

1. **Reproducible Gates**: Install from lockfile (`npm ci` / frozen lockfile), run syntax/lint, typecheck, tests, and dry-run packaging using the same commands developers run locally.
2. **Fast vs Slow Split**: Keep fast deterministic checks upfront so failures surface quickly.
3. **Least Privilege**: Scope `GITHUB_TOKEN` / workflow `permissions:` to minimum required (`contents: read` by default; `contents: write` only in dedicated release jobs).
4. **Secret Safety**: Store credentials in CI secret stores only; never echo secrets in logs or embed them in workflow files.
5. **Failure Triage**: Identify the exact failing stage, inspect raw logs, reproduce locally if possible, and fix the root cause instead of blind retries.
6. **Deploy & Rollback**: Confirm backward compatibility, DB migration order, health checks, and an actionable rollback or forward-fix path before deploying.
