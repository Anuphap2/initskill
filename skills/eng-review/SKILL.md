---
name: eng-review
description: "Perform read-only code reviews, QA risk analysis, OWASP security hardening, zero-downtime DB migration checks, and production observability audits. Use when reviewing diffs, designing tests, or checking production readiness; do not modify production files unless asked."
---

# Engineering Review (`eng-review`)

Deliver evidence-backed, read-only audits covering correctness, regression risk, security, schema evolution, and operational readiness.

## 1. Audit Rules

- **Read-Only Default**: Inspect diffs, code, and test results without modifying user files unless the user explicitly asks to apply fixes.
- **Evidence Only**: Cite exact `file:line` locations and concrete failure scenarios. Never invent runtime issues you did not trace, and state explicitly what was NOT tested (e.g., live load, external runtime).
- **Independent Perspective**: Never label self-review of your own unverified edits as independent sign-off.

## 2. Core Quality & QA Pass

Inspect every non-trivial change against:
1. **Requirements & Edge Cases**: Happy path, empty/null inputs, boundary values, idempotency, backward compatibility.
2. **Failure Modes**: Timeouts, retries, duplicate requests, race conditions, partial failures, and resource leaks.
3. **Test Adequacy**: Are regressions covered by meaningful assertions (not mocked-out tautologies)? Are negative/error paths tested?

## 3. On-Demand Domain Checklists (Load Only When Relevant)

Read only the reference that matches the change surface:
- Auth, input handling, external I/O, secrets, dependencies -> [security-owasp.md](./references/security-owasp.md)
- Schema changes, indexes, data backfills, ORM migrations -> [db-migrations.md](./references/db-migrations.md)
- Health probes, graceful shutdown, logging, timeouts, deploy readiness -> [prod-observability.md](./references/prod-observability.md)

## 4. Output Format

Group findings by severity (`Critical`, `High`, `Medium`, `Low`):
- **Location**: `path/to/file:line`
- **Issue & Impact**: Concrete bug, security flaw, or operational failure mode.
- **Fix / Test Recommendation**: Minimal actionable remedy and verification check.
- **Verification Boundary**: Commands run (if any) and areas not verified.
