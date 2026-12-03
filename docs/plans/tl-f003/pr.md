# tl-f003: 2FA login issues a single-purpose pending token

## Summary
After the password step, a 2FA user used to get a normal 5-minute access token that worked on every authenticated route,
including `POST /v1/auth/2fa/disable`, so the password alone could switch 2FA off. Login now issues a `2fa_pending` token that
only `/v1/auth/2fa/verify` accepts, and `get_current_user` accepts only access tokens. Both login pages now finish 2FA and land the
user signed in (`/login` used to bounce back to the login form; `/partner-login` had no 2FA step at all).

## Changelog
Security: the 2FA step no longer hands out a usable session before the code is entered; 2FA login now works on the partner portal.

## PR description
**What changed**
- Backend: `create_2fa_pending_token` (`sub`, `type: "2fa_pending"`, `iat`, `exp`), setting `jwt_2fa_pending_expire_minutes` (default 5);
  login's 2FA branch uses it; verify accepts only that type and catches `JWTError`; `get_current_user` rejects any token whose
  `type` isn't `access` (admin, partner and plan-gated routes inherit it). The API shape and the `totp_token` field name are unchanged.
- Frontend: `useAuth().verify2FA` sets the signed-in user after verify; a shared `TwoFactorForm` on `/login` and `/partner-login`;
  Back clears the pending token; `/partner-login` logs a rejected non-partner out through the provider.
- Docs: ADR-0002, decision register K10–K19, RUNBOOK (new optional env var, deploy note).

**Deploy note:** no transition window (decided in the grill, Q1.6). Anyone who typed their password in the 5 minutes before the
backend deploy gets "Invalid or expired 2FA token" and signs in again. `JWT_2FA_PENDING_EXPIRE_MINUTES` is optional (default 5);
nothing to set in Railway. Frontend and backend can deploy in either order.

**Why:** harness task `tl-f003`, raised at the tl-f001 plan checkpoint. It is **not** the security audit report's TL-F003
(MFA enforcement), which stays open.

**How it was decided** — [`grill.md`](grill.md): 27 questions in 4 rounds; 21 answered automatically from the code and docs with a
source and a score ≥ 0.8 (average 0.88); 6 went to a human (token state, lifetime, rollout, two frontend-scope calls, partner flow coverage).

**How the plan changed** — [`plan-review.md`](plan-review.md): the plan challenger raised 4 must-change items in round 1, three of
them tests that would have passed on main without the fix. All resolved in round 2.

**What the review panel caught** — [`review.md`](review.md): reviewer (Opus) and security-reviewer (sonnet) in parallel.
Round 1: reviewer 1 must-fix (no after-run evidence yet), security 0, both 0. Mutation checks by the reviewers: removing either
type check, or issuing an access token at login again, turns exactly the expected tests red.

**How it was tested** — [`test-report.md`](test-report.md):
- Backend: 96 passed (78 before + 18 new in `backend/tests/test_2fa.py`: 11 fail on main, 7 regression guards). ruff clean, tsc clean, `next build` clean.
- UI, automated with Playwright on desktop and mobile ([`ui-flow.mjs`](ui-flow.mjs), [`ui-flow-partner.mjs`](ui-flow-partner.mjs), screenshots in [`screenshots/`](screenshots/)):
  - before: `/login` bounces back to the login form after a successful verify; `/partner-login` shows "Not authenticated" and never shows the code form.
  - after: both flows pass on desktop and mobile with no unmocked calls and no console errors, including Back and the non-partner rejection.

**Follow-ups:** single-use pending tokens with per-user attempt caps and TOTP replay protection (K10); tell the assessor's owner
that the audit report's auth section (RS256, 15 min, blacklist, lockout) doesn't match the code (K18); the knowledge-base update in
[`knowledge-proposal.md`](knowledge-proposal.md) waits for a human.

## Run summary
From `docs/harness/runs.jsonl` (`python3 .claude/hooks/runlog.py summary --task tl-f003`). For the grill and plan rows, "Review rounds" means grill rounds and plan-challenge rounds. Tokens and cost: Claude Code did not report them to the harness, so they stay empty; we do not estimate.

| Step | Agent | Time | Questions (auto / human) | Review rounds | Must-fix | Tests (passed / run) | Tokens | Cost |
|---|---|---|---|---|---|---|---|---|
| intake | main | 1 min | – | – | – | – | – | – |
| grill | griller+answerer | 17 min | 27 (21 / 6) | 4 | – | – | – | – |
| plan | planner+plan-challenger | 6 min | – | 2 | plan-challenger 4 | – | – | – |
| build | implementer+panel+tester | 25 min | – | 2 | reviewer 1, security-reviewer 0 | 96 / 96 | – | – |
| ship | main | 0 min | – | – | – | – | – | – |
