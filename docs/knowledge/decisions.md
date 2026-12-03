# Decision register

Settled questions, so the next run's answerer reuses them instead of asking again.
Rows come from ADRs, from `/grill` answers (accepted by the agent or by a human), and from plan checkpoints.
Append only. If a decision is reversed, add a new row that says which row it replaces.

| # | Question | Answer | Source | Date | Task | Accepted by |
|---|---|---|---|---|---|---|
| K1 | Which file is the source of truth for agents? | `AGENTS.md`. `CLAUDE.md` and tool files only point to it; if they disagree, `AGENTS.md` wins. | ADR-0001; `AGENTS.md:3-4` | 2026-11-19 | harness | ADR |
| K2 | Where does a task's paper trail live? | `docs/plans/<id>/`: ticket, grill, plan, plan-review, review, test-report, screenshots, pr. | ADR-0001; `AGENTS.md` → Definition of done | 2026-11-19 | harness | ADR |
| K3 | Does a human still merge AI-reviewed PRs? | Yes. CI runs tests, lint and an AI review; a human merges. | ADR-0001 | 2026-11-19 | harness | ADR |
| K4 | What is the tenant column called? | `company_id` (not `organization_id`, as the audit report says). | tl-f001 `plan.md` OQ1; `AGENTS.md` → Conventions | 2026-11-19 | tl-f001 | human (checkpoint) |
| K5 | May we edit findings in `docs/TraceLayer_Security_Audit_Report.md` when we fix one? | No. It's a third-party assessor's signed attestation. Record the fix in `docs/RUNBOOK.md` and the PR; the owner tells the assessor. | tl-f001 `plan.md` → Plan checkpoint (OQ4 overridden) | 2026-11-19 | tl-f001 | human (checkpoint) |
| K6 | Can tenant and user ids go in logs? | UUIDs yes; emails, tokens, passwords and request bodies never. | `.claude/skills/security-check/SKILL.md` §4; tl-f001 `review.md` | 2026-11-19 | tl-f001 | agent |
| K7 | Which JWT claim tells an access token apart from other tokens? | `type: "access"`, set in `create_access_token`; the limiter already rejects any other type. | `backend/core/security.py:34`; `backend/core/limiter.py:46` | 2026-11-19 | tl-f001 | agent |
| K8 | Should request headers be logged on a 429? | No: they include the bearer token. | commit `c19bfa0` on PR #3 (`demo/rate-limit-debug-headers`) | 2026-11-25 | demo | human |
| K9 | How is a UI change checked? | An automated Playwright flow (`ui-flow.mjs`) on desktop and mobile, before and after; never a manual checklist. | `.claude/skills/ui-check/SKILL.md`; Dec 2 1:1 | 2026-12-03 | harness v2 | human |
