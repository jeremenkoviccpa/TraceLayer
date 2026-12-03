## Verdict: changes requested (round 1)

Panel: **reviewer** (correctness, plan fit; main model) and **security-reviewer** (`model: sonnet`), run in parallel on the same diff
`git diff 7d700e4..HEAD` (implementation `0062678..4cc852b` + UI flows `7560652`). Raw reports: `review/reviewer-r1.md`, `review/security-r1.md`.
Merged by `/build`. Tags: `[reviewer]`, `[security]`, `[both]`. Only the reviewer that raised an item ticks it.

## Must-fix
- [ ] `[reviewer]` docs/plans/tl-f003/screenshots/ — only `before` runs are on the branch. The test plan and AGENTS.md DoD item 3 need `after` runs (desktop + mobile) that end on `/dashboard` and `/partner/clients` with no unmocked calls. Closes when `after-*-result.json` shows `ok: true` on both devices and no `HTTP 599` in `problems`.

## Nice-to-have
- [ ] `[reviewer]` frontend/app/(auth)/partner-login/page.tsx:34-44 — no flow covers the non-partner rejection path (the reason step 8 moved to `useAuth().logout()`). Add a scenario: partner-only error shown, tokens cleared, `/v1/auth/logout` called, still on `/partner-login`.
- [ ] `[reviewer]` partner-login/page.tsx:72-73, login/page.tsx:68-70 — if `getCompany()` fails after a successful verify, tokens are stored and the user is set while the code form shows an error; a retry with a backup code spends a second code. Same as today's password path; not blocking.
- [ ] `[security]` backend/api/v1/auth.py:433-447 — no per-token or per-user attempt cap at verify; only 10/minute per IP. Accepted risk (grill Q1.3, K10, ADR-0002); follow-up ticket.
- [ ] `[security]` backend/api/v1/auth.py — verify uses two 401 texts ("Invalid 2FA state" vs "Invalid or expired 2FA token"). "Invalid 2FA state" needs a validly signed pending token first, so it is not an enumeration oracle. No action.

## Panel
| Reviewer | Model | Verdict | Must-fix | Nice-to-have |
|---|---|---|---|---|
| reviewer | main (Opus) | changes requested | 1 | 2 |
| security-reviewer | sonnet | clean | 0 | 2 |
| **both** | | | **0** | 0 |

Evidence both reviewers checked independently:
- Mutations on scratch copies: removing the `deps.py` type check fails exactly the 6 route-rejection tests; removing verify's check fails the 2 verify-rejection tests; issuing an access token at login again fails 10 tests.
- `jwt.decode` with garbage, empty, `alg: none`, bad `exp`, non-object payloads always raises `JWTError`, so `except JWTError` can't turn into a 500.
- Pending token reaches only verify; access and partner-switch tokens are rejected at verify; no tokens, codes or emails in logs, mocks, fixtures or screenshots.
- Backend: 96 passed.

**Correction from the merge:** `security-r1.md` says the diff "closes TL-F003". This task is harness `tl-f003`, not the audit report's TL-F003
("MFA not enforced for non-admin users", report §11.2); see `ticket.md`. The audit finding stays open.

**Process note:** the reviewer saw 4 transient `test_reports` errors ("users table doesn't exist") on its first full run because both
reviewers ran pytest against the same test database at once. They passed on re-run. Harness follow-up: give parallel reviewers separate test databases.
