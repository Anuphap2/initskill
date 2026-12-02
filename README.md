# ⚡ initskill v2 — Antigravity-First Local Agent Skill Manager

<p align="center">
  <b>3 high-signal workflow skills, progressive disclosure, and deterministic Git guardrails for Google Antigravity (and Codex).</b><br>
  <b>3 สกิลหลักที่คมชัด ลด Context Bloat พร้อม Progressive Disclosure และ PreToolUse Git Guard Hook สำหรับ Google Antigravity</b>
</p>

<p align="center">
  <a href="#-english"><b>🇬🇧 English</b></a> &nbsp;•&nbsp; <a href="#-ภาษาไทย"><b>🇹🇭 ภาษาไทย</b></a>
</p>

<p align="center">
  <a href="https://github.com/Anuphap2/initskill/actions/workflows/ci.yml"><img src="https://github.com/Anuphap2/initskill/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Anuphap2/initskill/actions/workflows/release.yml"><img src="https://github.com/Anuphap2/initskill/actions/workflows/release.yml/badge.svg" alt="Release"></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D20-brightgreen.svg" alt="Node.js >= 20">
  <img src="https://img.shields.io/badge/Version-2.0.0-blue.svg" alt="Version 2.0.0">
</p>

---

## 🇬🇧 English

### Why v2.0?

Instead of flooding your agent's context budget with 18+ overlapping prose reminders and repeated boilerplate, **`initskill` v2.0** distills everything into **3 mutually exclusive workflow skills** + **on-demand `references/`** + **deterministic `PreToolUse` Git guardrails**:

| Skill | Scope & Trigger | Progressive References (`references/`) |
| :--- | :--- | :--- |
| **`eng-build`** | Implementing features, fixing bugs, refactoring, TDD, and real execution evidence | `tdd-and-debugging.md` |
| **`eng-review`** | Read-only code review, QA risk analysis, OWASP security, zero-downtime DB migrations, production observability | `security-owasp.md`, `db-migrations.md`, `prod-observability.md` |
| **`eng-ship`** | Diff & secret hygiene, Git commit policy, CI/CD pipelines, and safe project-local skill authoring via `initskill` | `git-and-cicd.md`, `skill-authoring.md` |

### Built-in Deterministic Hook (`.agents/hooks.json`)

For Antigravity targets (`antigravity` / `both`), `initskill` installs a zero-dependency cross-platform `PreToolUse` hook (`.agents/hooks/git-guard.mjs`) that enforces Git safety at tool execution time:
- **Blocks (`deny`)**: `git push --force` / `-f`, `git reset --hard`, `git clean -f`, `git commit --amend`, `git add -A` / `.`, and staging secret files (`.env`, `*.pem`, `*.key`, `credentials.json`).
- **Policy-aware (`git commit`)**: Reads `.agents/project/agent-manager-config.json` (`ask` → prompts confirmation, `auto` → allows local commit, `off` → blocks).
- **Safe fail-open**: Non-git commands, read-only Git commands, and quoted commit messages are never disrupted. Disable with `--no-hooks` if desired.

### Quick Installation (Node.js >= 20)

#### Windows (PowerShell)
```powershell
git clone https://github.com/Anuphap2/initskill.git "$HOME\.agent-skills"; & "$HOME\.agent-skills\install.ps1"
```

#### macOS / Linux
```bash
git clone https://github.com/Anuphap2/initskill.git ~/.agent-skills && bash ~/.agent-skills/install.sh
```

### CLI Reference

| Command | Description |
| :--- | :--- |
| `initskill` | Interactive workspace setup |
| `initskill init --target antigravity --profile core --non-interactive` | Install all 3 core skills + lean `AGENTS.md` + Git guard hook |
| `initskill init --profile minimal --no-hooks` | Install `eng-build` + `eng-ship` without hooks |
| `initskill doctor --json` | Validate `AGENTS.md`, `SKILL.md` frontmatter, `references/` links, and `hooks.json` |
| `initskill list --json` | List profiles, skills, and progressive reference paths |
| `initskill config git-policy <ask\|auto\|off>` | Configure project Git commit policy |
| `initskill skill list\|inspect\|create\|update\|validate` | Safely manage project-local skills with SHA-256 optimistic concurrency |
| `node sync-global-skills.mjs [--dry-run]` | Prune legacy v1 skills and sync the 3 v2 skills to `~/.gemini/config/skills/` |

---

## 🇹🇭 ภาษาไทย

### ทำไมต้องรื้อใหม่เป็น v2.0?

`initskill` v2.0 แก้ปัญหาสกิลบวม, trigger ชนกัน, และ boilerplate 55 บรรทัดที่กิน context budget ใน v1.3 โดยยุบเหลือ **3 Core Workflow Skills** ที่ขอบเขตไม่ทับซ้อนกัน พร้อม **Progressive Disclosure (`references/`)** และ **Antigravity Lifecycle Hook (`.agents/hooks.json`)**:

1. **`eng-build`** — เขียนฟีเจอร์ แก้บั๊ก ทำ TDD (ล็อกขอบเขตไฟล์ก่อนแก้ + บังคับหลักฐานการรันเทสต์จริง)
2. **`eng-review`** — รีวิวโค้ดแบบ Read-Only, วิเคราะห์ QA/Regression และโหลด checklist เฉพาะทางเมื่อจำเป็น (`security-owasp.md`, `db-migrations.md`, `prod-observability.md`)
3. **`eng-ship`** — ตรวจ Diff & Secret, คุม Git Policy, ซ่อม CI/CD และจัดการ/สร้างโปรเจกต์สกิลผ่าน `initskill`

### คำสั่งที่ใช้งานบ่อย

```bash
# ติดตั้งชุดมาตรฐานครบ 3 สกิล + Git Guard Hook สำหรับ Antigravity
initskill init --target antigravity --profile core --non-interactive

# ตรวจสอบสุขภาพ workspace (ตรวจ frontmatter, ลิงก์ references/, และ hooks.json)
initskill doctor --json

# ซิงก์ 3 สกิล v2 ลง Global (~/.gemini/config/skills/) และล้างสกิล v1 เดิมอัตโนมัติ
node sync-global-skills.mjs --dry-run
node sync-global-skills.mjs
```

### อัปเดตและถอนการติดตั้ง

```powershell
# อัปเดต (Windows PowerShell)
cd "$HOME\.agent-skills"; git pull; node install.mjs --force

# ถอนการติดตั้ง (Windows PowerShell)
& "$HOME\.agent-skills\uninstall.ps1"
```
