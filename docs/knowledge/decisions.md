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
| K10 | Should the 2FA pending token be single-use or stateless? | Stateless, usable until it expires. Single-use, per-user attempt caps and TOTP replay are a follow-up. | tl-f003 `grill.md` Q1.3 | 2026-12-03 | tl-f003 | human |
| K11 | How long does the 2FA pending token live, and where is that set? | 5 minutes, setting `jwt_2fa_pending_expire_minutes`. | tl-f003 `grill.md` Q1.4 | 2026-12-03 | tl-f003 | human |
| K12 | When a token type change ships, is there a transition window for old tokens? | No, if the old tokens live at most minutes; users re-enter their password. | tl-f003 `grill.md` Q1.6 | 2026-12-03 | tl-f003 | human |
| K13 | Do frontend and backend deploy together? | No: Vercel and Railway, each from main; keep API request/response shapes backward compatible. | `docs/RUNBOOK.md:30-31`; tl-f003 `grill.md` Q1.5 | 2026-12-03 | tl-f003 | agent (0.85) |
| K14 | Where do our HS256 JWTs get decoded? | Only `core/deps.py` (`get_current_user`), `core/limiter.py` and `/2fa/verify`. Ingest uses hashed API keys; SSO decodes third-party tokens. | tl-f003 `grill.md` Q1.2 | 2026-12-03 | tl-f003 | agent (0.92) |
| K15 | Which 401 text for a token of the wrong type? | The existing text for that place: `Invalid token` in `get_current_user`, `Invalid or expired 2FA token` at verify. Don't reveal the token was valid but the wrong kind. | tl-f003 `grill.md` Q3.2, Q3.3 | 2026-12-03 | tl-f003 | agent (0.87-0.88) |
| K16 | How do UI flows talk to the API? | Mock it with `context.route` (CI runs the frontend without a backend); backend tests prove the real API. Never reload after a login step, or client-state bugs hide. | tl-f003 `grill.md` Q3.4, Q3.5 | 2026-12-03 | tl-f003 | agent (0.80-0.88) |
| K17 | How do backend tests get a 2FA user and expired tokens? | Through the real API (register → `/2fa/setup` → `/2fa/enable` with `pyotp`); expired tokens via `expire_minutes=-N`; patch the 2FA email senders. | tl-f003 `grill.md` Q4.3; `backend/tests/test_rate_limit.py:111-112` | 2026-12-03 | tl-f003 | agent (0.88) |
| K18 | Does the audit report's description of auth match the code? | No: it says RS256, 15-minute access tokens, a blacklist and lockout; the code has HS256, 30 minutes and neither. Don't edit the report (K5); tell the owner. | tl-f003 `grill.md` (answerer note); `docs/TraceLayer_Security_Audit_Report.md:286-294` | 2026-12-03 | tl-f003 | agent |
| K19 | How is the half-logged-in 2FA state represented? | A JWT with `type: "2fa_pending"` (claims `sub`, `type`, `exp`, `iat`) that only `POST /v1/auth/2fa/verify` accepts; `get_current_user` accepts only `type: "access"`. | ADR-0002 | 2026-12-03 | tl-f003 | ADR |
