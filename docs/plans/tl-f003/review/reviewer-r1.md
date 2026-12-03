# tl-f003 review, round 1 (correctness reviewer)

Diff: `git diff 7d700e4..HEAD` (0062678..4cc852b, plus the tester's 7560652).

## Verdict: changes requested

I found no defect in the code. The verdict is "changes requested" only because the plan's UI after-run hasn't been
done yet (Must-fix 1). When the tester commits a passing after-run, this review is clean.

## Must-fix
- [ ] docs/plans/tl-f003/screenshots/ — The branch has only the `--label before` runs. The test plan needs `--label after`
  for `ui-flow.mjs` and `ui-flow-partner.mjs`, on desktop and mobile, ending on `/dashboard` and `/partner/clients` with
  no unmocked calls. AGENTS.md "done" item 3 also asks for desktop and mobile screenshots of a UI change. Without the
  after-run, nothing on the branch shows that the bounce fix (Q1.7) and the partner 2FA step (Q1.8) work in a browser.
  This closes when `after-*-result.json` shows `ok: true` on both devices and `problems` has no `HTTP 599` entry.

## Nice-to-have
- [ ] frontend/app/(auth)/partner-login/page.tsx:34-44 — No flow tests the non-partner rejection path that step 8
  changes: a 2FA user whose company isn't a partner signs in on `/partner-login`, `logout()` runs through the provider,
  and the page returns to the password form with the partner-only error. The only reason for this part of step 8 is
  that the provider now clears `user` (`api.logout()` alone left it set), and no test checks that. You could add a
  third scenario to `ui-flow-partner.mjs`, using the `/login` 2FA user from `ui-flow.mjs`: assert that the error text
  shows, that `access_token` and `refresh_token` are gone from localStorage, that `/v1/auth/logout` was called, and
  that the URL is still `/partner-login`.
- [ ] frontend/app/(auth)/partner-login/page.tsx:72-73 and frontend/app/(auth)/login/page.tsx:68-70 — If `getCompany()`
  (or `me()` inside `verify2FA`) fails after verify succeeded, the code form shows the error. By then the tokens are
  stored and the provider user is set. Submitting again re-sends the same pending token. That works, because the token
  is stateless, but a backup code would be spent a second time. This was already true of the password path, so it
  doesn't block. A later fix: on a post-verify failure, call `logout()` and `resetTotp()`.

## What I checked
- **Plan fit:** every step is done.
  - Steps 1-3 and 6-8 match the plan text.
  - Step 4: all "Fails on main" and "Regression guards" cases are present.
  - Step 5: both flows are present.
  - Step 9: the ADR-0002, K19 and RUNBOOK row and section are present.
  - The "Follow-ups (implementer)" items (`onCodeChange`, the static `api` import, `htmlFor`/`id`, `autoComplete`) are
    small and match what's described.
- **plan-review items:**
  - PC1: verify cases use the 2FA user's `sub` and a live `pyotp` code, and assert the detail text (`test_2fa.py:184-201`).
  - PC2: tests are split into fails-on-main and guards. Route rejections use the real login token.
  - PC3: flows wait for a user-only heading, then assert the URL after `settle`. `/v1/org/company` has
    `onboarding_completed` and `is_partner_account`.
  - PC4: the catch-all is registered first, and `unmocked` is asserted at the end. CORS headers and `OPTIONS` are handled.
  - PC5: `setup` (secret unchanged) and `backup-codes` are covered.
  - PC6: the guard calls the real switch.
  - PC7: one `now` is used. The test asserts against `settings * 60` and checks the default of 5 separately.
  - PC8: single-use tokens are listed under "Deferred" in the ADR.
  - PC9: the RUNBOOK row is marked optional, default 5.
  - PC10: neither before JSON has an `HTTP 599` entry in `problems`. Both before failures are the expected ones:
    `ui-flow` shows "now on /login" after 1 verify call, and `ui-flow-partner` says the 2FA form never appears.
- **Contracts:**
  - `TokenResponse` and the `totp_token` name are unchanged on login and on verify.
  - 401 texts are unchanged: `Invalid token`, `Invalid or expired 2FA token`, `Invalid 2FA state`, `Invalid authentication code`.
  - Every `create_access_token` issuer still sets `type: access`: auth, org invite, Google, SSO, partner switch.
  - `decode_access_token` has three call sites (`deps.py`, `auth.py` verify, `limiter.py`). Only `limiter.py` is
    untouched, which matches Q2.4.
- **`except JWTError` narrowing:** I fed jose's `jwt.decode` garbage, a non-object payload, a non-numeric `exp`,
  non-UTF-8 bytes, `alg: none` and an empty string. Every one raised `JWTError`, so none of them can produce a 500.
- **Mutations** (scratch copy at `/private/tmp/claude-501/s/846307495649/scratchpad/rv-mut`; the repo was not touched):
  - Dropping the `deps.py` allowlist made exactly the 6 route-rejection tests fail.
  - Dropping the verify type check made exactly `test_verify_rejects_access_token` and
    `test_verify_rejects_token_without_type` fail.
  - Changing login back to `create_access_token(..., expire_minutes=5)` made 10 tests fail: the login shape, the 6
    rejections, both success tests and backup reuse.
- **Test runs:**
  - `test_2fa.py` with the 2FA, partner, rate-limit and reports subset: 37 passed.
  - The first full-suite run had 4 `test_reports.py` errors ("relation users does not exist"). They passed on re-run.
    That looks like another run using the shared test DB at the same time, not this diff.
  - `tsc --noEmit --incremental false` is clean.
  - I couldn't run `ruff`: there's no binary in the scratch venv or the repo venv.
- **Commits:** none carry attribution trailers.
