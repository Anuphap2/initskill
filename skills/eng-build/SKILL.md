---
name: eng-build
description: "Implement features, fix bugs, or refactor code with strict scope lock, impact tracing, TDD, and real execution evidence. Use when modifying source code or fixing failing behavior; do not use for read-only audits or Git release/CI tasks."
---

# Engineering Build (`eng-build`)

Execute code changes with minimal blast radius, zero invented requirements, and verifiable test evidence.

## 1. Scope Lock (Before Editing)

1. Read `.agents/project/project-context.md`, `.agents/project/architecture.md`, and manifest/scripts (`package.json`, `pyproject.toml`, etc.) first to locate entry points and standard commands.
2. Inspect only the target modules and direct callers/dependents — avoid recursive full-repo sweeps or reading huge unrelated files.
3. Declare before editing:
   - **Target files** (in-scope) and **explicit non-goals** (out-of-scope).
   - **Acceptance criteria** (observable, testable outcomes).
   - **Invariants & compatibility** (public APIs, schemas, state transitions that must not break).
4. If a required contract, behavior, or business rule is ambiguous or missing, stop and ask using `[NEED_INFORMATION]` instead of guessing or adding unrequested features.

## 2. Minimal, Maintainable Implementation

- Reuse existing project conventions, helpers, and dependencies before introducing new abstractions.
- Keep diffs surgical: do not reformat, refactor, or touch files outside the declared scope.
- Separate pure business logic from I/O, framework glue, and presentation so behavior stays testable.
- Handle empty states, boundary inputs, errors, and failure modes explicitly; never silence errors or disable lint/type checks to force a pass.
- Prefer project-native commands (`npm test`, `pytest`, etc.) over ad-hoc inline shell scripts.

## 3. TDD & Safe Test Repair

- When adding behavior or fixing a bug in a codebase with a runnable test suite, follow Red-Green-Refactor and consult [tdd-and-debugging.md](./references/tdd-and-debugging.md).
- Never weaken assertions, skip failing tests, or edit production code solely to mask a test defect.

## 4. Verification & Evidence Gate

Before reporting completion:
1. Run the relevant unit/integration tests, typecheck, lint, and build commands.
2. Inspect the final `git diff` to confirm every changed line is in scope and free of debug leftovers or secrets.
3. Report:
   - Modified files and concise rationale.
   - Exact commands executed and their real outcomes (never claim checks ran without output).
   - Remaining limitations, risks, or newly recorded entries in `.agents/project/technical-debt.md`.
