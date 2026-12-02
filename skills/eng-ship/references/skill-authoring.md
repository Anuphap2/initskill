# Project-Local Skill Authoring & `initskill` CLI Reference

Load this reference when initializing a workspace, running diagnostics, or creating/updating skills under `.agents/skills/`.

## Anti-Skill-Hell Rules

1. **Reuse First**: Check existing skills before creating a new one. Keep total active skills small and non-overlapping.
2. **Narrow, Mutually Exclusive Triggers**: Frontmatter `description` must state both **when to use** and **when NOT to use** the skill.
3. **Progressive Disclosure**: Keep `SKILL.md` lean (~40-70 lines). Move deep checklists, templates, or runbooks into `references/` and link them via relative paths.
4. **No Boilerplate / No Duplication**: Do not repeat general coding advice or `AGENTS.md` rules inside every skill.
5. **Deterministic Helpers**: Use scripts in `scripts/` or lifecycle hooks in `.agents/hooks.json` for checks that must never rely on memory alone.

## `initskill` CLI Quick Reference

```text
# Diagnostics & inspection
initskill doctor --json
initskill list --json

# Initialize / upgrade workspace (Antigravity default)
initskill init --target antigravity --profile core --non-interactive --json
initskill init --profile core --dry-run

# Configure Git commit policy
initskill config git-policy ask|auto|off

# Safe project-local skill lifecycle
initskill skill list --json
initskill skill inspect <name> --json
initskill skill create <name> --description "..." [--from-file <draft>] --dry-run --json
initskill skill update <name> --from-file <draft> --expected-hash <sha256> --json
initskill skill validate --json
```

## Safe Adaptation Procedure

1. Scope edits strictly to `.agents/skills/<name>/`. Never modify global skills or project safety policy as a side effect.
2. For updates, run `initskill skill inspect <name> --json` first to capture the reviewed SHA-256 hash, then pass `--expected-hash` so concurrent edits are never silently overwritten.
3. Run `initskill skill validate --json` and `initskill doctor --json` after every change.
4. Exercise the adapted skill on a realistic task to confirm behavioral quality — metadata validation alone is not proof of usefulness.
