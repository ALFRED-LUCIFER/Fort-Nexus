# Factory cleanup — what was removed and what was kept

Branch `chore/factory-cleanup`. The full pre-cleanup tree is the git tag **`pre-factory-cleanup`**: `git show pre-factory-cleanup:<path>` recovers anything below.

Why: NEXUS is becoming the **NEXUS Software Factory** (multi-tenant delivery pipeline: Intake → Triage → Plan → Build → Verify → Accept → Merge → Release → Live; design in the Claude Design project "NEXUS Software Factory"). The single-owner personal-assistant features don't carry over, so they were cut before building on top of them. This file is the record; `docs/PRD.md` still describes the pre-Factory product until the Factory PRD replaces it.

## Kept (the engine the Factory builds on)

| Area | Where | Becomes in the Factory |
|---|---|---|
| Runner, sandbox, Claude engine, git worktrees | `apps/runner` | Build / Verify stages |
| Self-healing loop (3 repair rounds, own test run, QA review, Keep fixing, feedback) | `apps/runner/src/repair*`, `qa.ts`, `apps/api/src/job-feedback.ts` | Verify + Rework |
| Approval gate with action hash; nothing pushed unless tests passed | `issue-to-pr.ts`, `approvals` | Gates (Plan, Accept, Merge, Release) |
| Typed jobs, leases, reaper, idempotency, audit log, correlation IDs | `jobs.ts`, `audit.ts`, `sse.ts` | Work-item execution |
| Emergency stop, daily + per-job budgets, AI spend reserve/settle | `system.ts`, `ai-spend.ts`, `ai-cost.ts`, `ai.ts` (`callTool`, `runToolLoop`) | Autonomy limits, cost by agent. `ai-spend` and `runToolLoop` are unused today on purpose: the Triage/Planner agents will call them. |
| GitHub App, repository catalog, issues, repo health, push retry | `apps/api/src/github/`, `repos.tsx` | Repositories, Merge |
| SSRF guard | `net-guard.ts` | Outgoing webhooks, Sources |
| Workspaces / projects with decoy-tested isolation | `workspaces.ts` | Project access (needs org + RBAC on top) |
| Notifications + Inbox + approvals list | `notifications.ts`, `Inbox.tsx` | Inbox ("needs a person") |
| Agent profile versions | `apps/api/src/agents/` | Agents (Git-managed in the Factory; the roster and tools still hold the old keys) |
| Job drafts (words → issue → job) | `job-drafts/` | Intake |
| Auth (GitHub sign-in, sessions), remote-access report, backup/restore, Compose deploy | `auth.ts`, `scripts/`, `infra/` | unchanged |
| Web shell, Code / Systems / Agents areas, run drawer, jobs, repos, settings | `apps/web/src/board/` | Re-skinned to the Factory design |

## Removed

Talk (conversations, proposals), voice, the Cofounder panel and update whispers/toasts, Today (`/v1/home`), research (watchlists, findings, deep dives, opportunities, web search), plans (Chief of Staff plans), monitoring (monitored apps, incidents, triage), business connectors and metrics, n8n automations, Claude cloud handoff, web push (VAPID, service worker, devices, preferences), the "Plan only" placeholder, the Ask and Plan command-bar modes.

Also removed: their contracts (`packages/contracts`), tests, runbooks (`business-connector`, `claude-cloud`, `n8n`, `push`, `voice`, `web-search`), specs (`cloud-handoff`, `cofounder-wave`, `p1-wave-1..5`, `today-and-areas`), `p1-*` and `ops-wave` kickoff docs, the Cofounder design file, and the config/env for them (`NEXUS_SEARCH_FILE`, `NEXUS_VOICE_FILE`, `NEXUS_PUSH_FILE`, `NEXUS_CLAUDE_CLOUD_FILE`, `NEXUS_CONNECTORS_DIR`).

Also removed in the recheck: unused deps (`web-push`, `@mozilla/readability`, `fast-xml-parser`, `linkedom`), the `plan:` idempotency-key namespace, the cloud-handoff PR lookup, dead audit target types, and research/Talk wording in runbooks and comments.

Setup checklist: `WEB_SEARCH` and `CLAUDE_CLOUD` steps are gone. The checklist and the repository-attention list moved from Today onto the Code page.

## Database — read before deploying

Migration `0018_drop_personal_assistant.sql` **drops 31 tables** (research, plans, monitoring, business, automation, conversations, voice, cloud handoff, push). It runs when the API starts. Take a backup first (`node scripts/backup.mjs`). Migrations 0006–0015 stay as history.

Left for the Factory data model (not touched here): the `notifications` columns `incident_id`, `plan_id`, `research_run_id`, `deep_dive_id`, `opportunity_id`; the DEV/BUSINESS workspace mode; the `AgentKey` roster (Chief of Staff, AI researcher, Financial analyst) and `AgentTool` values `research.*`, `business.metrics`, `monitoring.read`. Stored agent-profile rows may use them, so they change together with the new agents.

## Numbers

189 files changed, about 45,000 lines removed. After the cleanup: api 269, web 237, runner 423 (+1 skipped), contracts 16 tests pass; typecheck, lint and prettier clean.

## Next

1. Factory PRD replaces `docs/PRD.md` Parts D–E (read the four PRDs in the design project's `uploads/` first).
2. Tenancy: orgs, seats, roles, per-project access.
3. Work-item state machine with the nine stages, gates and risk tiers R1–R3.
4. Sources (Jira, Slack, webhook) into Intake; Triage and Planner agents.
