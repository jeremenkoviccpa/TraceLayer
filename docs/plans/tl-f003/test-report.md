# Test report: tl-f003

Tested on `tl-f003-2fa-pending-token` at `4573316` plus this commit (UI flow, after-run and this report), 2026-12-03.
Review verdict before testing: changes requested (round 1). The one must-fix is the missing after-run, which this
commit adds. It also covers the reviewer's nice-to-have: a non-partner rejection scenario on `/partner-login`.

## Commands and results

| Command | Result |
|---|---|
| `scratchpad/pytest.sh -q` (runs `pytest backend/tests` from a scratch cwd with `env -i`, `APP_ENV=test`, throwaway Postgres `tracelayer_test` on :55433; `backend/.env` not loaded) | **96 passed**, 0 failed, 0 errors (33.1 s) |
| `cd backend && ../.venv/bin/ruff check .` | **All checks passed** (exit 0) |
| `cd frontend && npx tsc --noEmit --incremental false` | **Pass**, exit 0, no output |
| `cd frontend && npm run build` | **Not re-run by the tester.** /build ran it for the HEAD frontend in the worktree `scratchpad/tl-after` (frontend unchanged since `4cc852b`; this commit changes no frontend code), and it passed. That production build is what served the after-run on :3300 |
| `APP_URL=http://localhost:3300 node .claude/skills/ui-check/run-flow.mjs docs/plans/tl-f003/ui-flow.mjs --out docs/plans/tl-f003/screenshots --label after` | **PASS** desktop, **PASS** mobile, exit 0, `problems: []` on both |
| `APP_URL=http://localhost:3300 node .claude/skills/ui-check/run-flow.mjs docs/plans/tl-f003/ui-flow-partner.mjs --out docs/plans/tl-f003/screenshots --label after` | **PASS** desktop, **PASS** mobile, exit 0, `problems: []` on both |
| `APP_URL=http://localhost:3100 node .claude/skills/ui-check/run-flow.mjs docs/plans/tl-f003/ui-flow-partner.mjs --out docs/plans/tl-f003/screenshots --label before` (base frontend, `7d700e4`, which matches `main`'s frontend; dev server) | **FAIL** desktop, **FAIL** mobile, exit 1. This is expected, see below. Re-run because the flow file changed |
| HEAD `backend/tests/test_2fa.py` run against a worktree at `0062678` (setting and helper only, no behaviour change) | **11 failed, 7 passed**, which confirms the split below. Worktree removed afterwards |

There's no `HTTP 599` (unmocked call) in any after result. `grep -c 599 after-*-result.json` gives 0 for both files.

## Backend tests (`backend/tests/test_2fa.py`, 18 tests)

The implementer wrote these, and the reviewers checked them with mutations (see `review.md`: dropping the `deps.py` type
check fails exactly the 6 route-rejection tests; dropping verify's type check fails the 2 verify-rejection tests; issuing
an access token at login again fails 10). I ran HEAD's test file against the backend at `0062678`, the commit that adds only
`jwt_2fa_pending_expire_minutes` and `create_2fa_pending_token`. **11 failed and 7 passed.**

On a literal `main` the file can't even be imported (`create_2fa_pending_token` doesn't exist), so all 18 would error. The
11/7 split below is the meaningful one: it shows which tests depend on the behaviour change.

The file's section headers put `test_pending_expiry_setting_defaults_to_5_minutes` under "Fails on main", so the file shows 12/6.
That test fails on `main` (the setting doesn't exist there) but passes at `0062678`, so here it counts as a guard (7).

### Fail without the change (11)

| Test | What it proves |
|---|---|
| `test_login_with_2fa_returns_pending_token_only` | Password login for a 2FA user gives `requires_2fa`, empty access and refresh tokens, and a `totp_token` with `type == "2fa_pending"`, the right `sub`, no `company_id`, and `exp - iat` = the setting × 60. |
| `test_pending_token_rejected_on_me` | The real pending token from login gets 401 `"Invalid token"` on `GET /v1/auth/me`. |
| `test_pending_token_cannot_disable_2fa` | The pending token plus the real password can't turn 2FA off (401), and a fresh login still stops at the code step. |
| `test_pending_token_cannot_reset_2fa_secret` | `POST /2fa/setup` with the pending token gets 401, and a code from the original secret still verifies, so the stored secret is unchanged. |
| `test_pending_token_cannot_regenerate_backup_codes` | `POST /2fa/backup-codes` with the pending token gets 401, and the original backup codes still work. |
| `test_pending_token_rejected_on_admin_route` | An admin route (`GET /v1/org/invites`) rejects the pending token (401). |
| `test_pending_token_rejected_on_partner_route` | A partner route (`GET /v1/partner/clients`) rejects a 2FA partner's pending token (401). |
| `test_verify_rejects_access_token` | A normal access token for the 2FA user, sent with a valid TOTP, can't be traded at verify: 401 `"Invalid or expired 2FA token"`. |
| `test_verify_rejects_token_without_type` | A correctly signed token with no `type` claim plus a valid TOTP is rejected at verify with the same 401 detail. |
| `test_verify_with_totp_logs_in` | Login's pending token plus a TOTP gives working tokens, and `/me` returns the right user and company. |
| `test_verify_with_backup_code_logs_in` | Login's pending token plus a backup code gives a working access token. |

### Regression guards: pass before and after (7)

| Test | What it proves |
|---|---|
| `test_pending_expiry_setting_defaults_to_5_minutes` | `Settings.jwt_2fa_pending_expire_minutes` defaults to 5, so no Railway change is needed before deploy. It fails on `main`, where the setting doesn't exist, and passes from `0062678` on. |
| `test_verify_rejects_wrong_key_token` | A `2fa_pending` token signed with another key gets 401 `"Invalid or expired 2FA token"`. |
| `test_verify_rejects_expired_pending_token` | An expired pending token (`expire_minutes=-1`) gets the same 401. |
| `test_backup_code_cannot_be_reused` | A backup code works once. The second use gets 401 `"Invalid authentication code"`. |
| `test_login_without_2fa_returns_working_tokens` | Login for a user without 2FA still returns usable access and refresh tokens. |
| `test_refreshed_access_token_still_works` | An access token from `/auth/refresh` is still accepted by `get_current_user`, so the new type check doesn't reject refresh-issued tokens. |
| `test_partner_switch_token_still_works` | The real `GET /v1/partner/clients/{id}/switch` token gets 200 on `/me` with the client's `company_id`, so the type check doesn't break partner client switching. |

## UI flows (`ui-check` skill)

The API is mocked with `context.route` (K16). A catch-all `**/v1/**` route is registered **first**; it records the call and answers 599. Specific mocks registered after it take precedence.
Each flow ends with `expect(unmocked.length === 0)` and never reloads after verify (Q3.5). Each flow has exactly one `page.goto`.

- `docs/plans/tl-f003/ui-flow.mjs` (`login-2fa`): unchanged in this commit.
- `docs/plans/tl-f003/ui-flow-partner.mjs` (`partner-login-2fa`): **extended** in this commit with scenario A, the
  non-partner rejection. The overrides answer only the non-partner user's requests and pass everything else to the
  `ui-flow.mjs` mocks with `route.fallback()`, so the catch-all is still the first route registered.
  - **A.** `twofa@example.com` (company `is_partner_account: false`) signs in on `/partner-login`, gets the code step, and verifies.
    The flow then checks:
    - the partner-only error is shown;
    - the company was loaded with the verified session;
    - the user is still on `/partner-login`;
    - `access_token` and `refresh_token` are gone from localStorage;
    - `POST /v1/auth/logout` was called exactly once, with the verified session's refresh token;
    - the password form is back and the code form is gone.
  - **B.** The existing scenario, unchanged, on the same page: a 2FA partner signs in, verifies, and lands on `/partner/clients`.
    It adds two checks: the code field is empty, and no second logout happened. The pending-token-never-sent-to-`/me` check now covers both users' tokens.

  A runs before B so the flow keeps a single page load and never reloads after either verify.

### Results

| Flow | Device | Before (base `7d700e4`, dev server :3100) | After (HEAD build, :3300) |
|---|---|---|---|
| `login-2fa` | Desktop Chrome | **FAIL**: `expectation failed: still on /dashboard after the verify mock was called (verify calls: 1, now on /login)` | **PASS** |
| `login-2fa` | iPhone 13 | **FAIL**: `expectation failed: still on /dashboard after the verify mock was called (verify calls: 1, now on /login)` | **PASS** |
| `partner-login-2fa` | Desktop Chrome | **FAIL**: `expectation failed: the 2FA code form appears on /partner-login after a requires_2fa login (login calls: 1, error shown: "Not authenticated")` | **PASS** |
| `partner-login-2fa` | iPhone 13 | **FAIL**: `expectation failed: the 2FA code form appears on /partner-login after a requires_2fa login (login calls: 1, error shown: "Not authenticated")` | **PASS** |

The before failures are the ones the plan expected. Base `/login` bounces back to `/login` after verify. Base `/partner-login` has no 2FA step: it stores the empty
tokens and fails on `getCompany` with "Not authenticated". The base flow fails before it reaches scenario B or the rejection checks.

Each before run also lists two CSP console errors in `problems`: the dev server's Vercel `script.debug.js` and `speed-insights/script.debug.js`,
both blocked by CSP. They come from dev mode, not from this change. The production build has no such errors (`problems: []`).

`before-login-2fa-*` comes from the earlier run (commit `7560652`). `ui-flow.mjs` hasn't changed since, so it still applies.
`before-partner-login-2fa-*` was re-run in this commit against the extended flow. It replaces the earlier files, which used the old step names.

### Screenshots (`docs/plans/tl-f003/screenshots/`)

I opened and checked every screenshot listed below. Text is readable on both devices, and no screenshot shows the page overflowing sideways (the runner also checks overflow at the end of each run).

**`login-2fa`, after (desktop / mobile)**
- `after-login-2fa-{desktop,mobile}-01-login-form.png`: the /login form, filled in for the non-2FA user.
- `after-login-2fa-{desktop,mobile}-02-no-2fa-dashboard.png`: the non-2FA user is on the dashboard. On desktop the sidebar shows `plain@example.com`; on mobile the sidebar is collapsed.
- `after-login-2fa-{desktop,mobile}-03-2fa-form.png`: the 2FA user's code step on /login: "Two-factor authentication" box, empty code field, Verify disabled, "Back to login". The form is caught mid fade-in, so it looks pale.
- `after-login-2fa-{desktop,mobile}-04-after-verify.png`: after verify, with no reload: the dashboard for the 2FA user (`twofa@example.com` in the desktop sidebar).
- `after-login-2fa-{desktop,mobile}-05-back-to-password.png`: after "Back to login", the password form returns with the email kept.
- `after-login-2fa-{desktop,mobile}-06-2fa-code-entered.png`: the second code step, with the code entered in a field that started empty.
- `after-login-2fa-{desktop,mobile}-07-dashboard-after-back.png`: the dashboard after the second verify.

**`partner-login-2fa`, after (desktop / mobile)**
- `after-partner-login-2fa-{desktop,mobile}-01-nonpartner-login-form.png`: /partner-login filled in for the non-partner 2FA user.
- `after-partner-login-2fa-{desktop,mobile}-02-nonpartner-2fa-form.png`: the code step on /partner-login, with the code entered.
- `after-partner-login-2fa-{desktop,mobile}-03-nonpartner-rejected.png`: after verify, the red banner "This login is for partner accounts only. Please use the regular sign in." shows above the password form, still on /partner-login.
- `after-partner-login-2fa-{desktop,mobile}-04-partner-login-form.png`: the same page with the partner's email entered; the rejection banner is still visible until submit.
- `after-partner-login-2fa-{desktop,mobile}-05-partner-2fa-form.png`: the partner's code step, with the code entered.
- `after-partner-login-2fa-{desktop,mobile}-06-partner-after-verify.png`: `/partner/clients` with the "Clients" heading and the empty state. The desktop sidebar shows `partner@example.com`; on mobile the header and menu button show.

**Before (base)**
- `before-login-2fa-{desktop,mobile}-01..04`, `-05-failure.png`: the earlier run. The 2FA user verifies and ends on /login instead of the dashboard.
- `before-partner-login-2fa-{desktop,mobile}-01-nonpartner-login-form.png`: base /partner-login, filled in.
- `before-partner-login-2fa-{desktop,mobile}-02-no-2fa-form.png`: base shows "Not authenticated" in a red banner, and no code step.
- `before-partner-login-2fa-{desktop,mobile}-03-failure.png`: the same state when the flow failed.

Observations, none of them blocking:
- In the `*-2fa-form` / `*-code-entered` shots the Verify button looks paler than the Sign in button. It's the same `bg-brand-600`, caught
  partway through the fade from its disabled state; the flow clicks it right after and the click works.
- On mobile, the dashboard shots don't show the signed-in email because the sidebar is collapsed. The flow's `expect` that the email is visible still passed.

## What couldn't be tested, and why

- **Which `logout()` /partner-login calls.** Plan step 8 switched from `api.logout()` to the provider's `useAuth().logout()`. The flow shows that a logout happens:
  tokens are cleared, `POST /v1/auth/logout` is called once with the right refresh token, and the page stays on /partner-login.
  It can't tell which of the two functions made those calls. Both clear the tokens and make the same request; the only difference is the provider's in-memory `user`,
  which /partner-login never renders. Scenario B then signs in another user on the same page, which replaces that state. Telling the two apart would need a
  page that reads `useAuth().user` without a reload, or a component test. The frontend has no component test setup.
- **The UI against the real backend.** Both flows mock the API (K16; CI runs the frontend without a backend). The backend tests above cover the
  backend side of the contract (pending token at login, verify, and rejection on other routes).
- **`getCompany()` failing after a successful verify** (reviewer nice-to-have 2). Not covered. The reviewer called it existing behaviour and not blocking.
- **`npm run build`.** I didn't re-run it myself; I rely on /build's passing build of the same frontend in `scratchpad/tl-after`, which served the after-run.
