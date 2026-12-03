## Round 1

Checked against: `backend/core/deps.py`, `backend/core/security.py`, `backend/core/config.py`, `backend/api/v1/auth.py`
(login `:127-157`, 2FA routes `:351-498`), `backend/api/v1/partner.py:209-236`, every `create_access_token` / `jwt.encode`
caller, `backend/tests/test_rate_limit.py`, `backend/tests/conftest.py`, `frontend/components/auth-provider.tsx`,
`frontend/lib/api.ts`, both login pages, `(dashboard)/layout.tsx`, `(partner)/layout.tsx`, `.claude/skills/ui-check/run-flow.mjs`,
`SKILL.md`, the `ui-flows` CI job, `.env.example`, the RUNBOOK env table.

The allowlist itself is safe. Every issuer of our HS256 JWT goes through `create_access_token`, which sets `type: "access"`.
That covers register, login, refresh, verify, Google, SSO, invite and the partner switch. The partner switch only adds
`partner_id`. The only `type` override is `test_rate_limit.py`'s `_wrong_type_token`, and it runs against a standalone
app that never touches `get_current_user`. Nothing in the frontend decodes JWTs. The API shape doesn't change. No migration.

### Must change

- [x] PC1 — Test plan, verify cases — Two of the four verify-rejection cases will pass on `main` for the wrong reason
  unless the plan pins down how they are built. Verify on `main` loads the user by `sub` and returns 401 `Invalid 2FA state`
  when the user has no 2FA (`auth.py:435-439`). It returns 401 `Invalid authentication code` when the code is wrong. So an
  "access token → 401" test that uses an ordinary user's token (e.g. from `register`) or a wrong code is green on `main`.
  The "no type" case has the same problem. What to change: for "access token" and "no type", the `sub` must be the
  **2FA-enabled** fixture user and the request must carry a **currently valid TOTP** (`pyotp.TOTP(secret).now()`). Assert
  `status == 401` **and** `detail == "Invalid or expired 2FA token"`. Then the only thing that can reject is the new type check.

> planner: done, test plan "Fails on main" now builds the access-token and no-type verify cases with `sub` = the 2FA-enabled user and a valid `pyotp` code, and asserts 401 plus `detail == "Invalid or expired 2FA token"`.

- [x] PC2 — Test plan, header "each case fails on `main`" — That claim is false for several listed cases, so a reviewer
  can't trust the label. These pass on `main` today:
  - verify with a wrong-key token (decode fails → 401);
  - an expired token (decode fails → 401 on `main` too; with the helper it only "fails" because the import fails);
  - backup-code reuse (`main` already consumes the code, `auth.py:449-451`);
  - TOTP and backup-code success (the `main` login token is accepted by verify).
  What to change: split the list into **fails on main** and **regression guards**. Fails on main: the login shape, the four
  route rejections, verify rejecting an access token or a missing type (per PC1), and success via the **pending** token.
  Regression guards: wrong key, expired, backup reuse. Build the route-rejection cases from the token that the real
  `POST /v1/auth/login` returns, not from the helper. Then reverting either the login branch or the `deps.py` check turns them red.

> planner: done, test plan is now split into "Fails on main" and "Regression guards" (wrong key, expired, backup reuse moved to guards), and route rejections use the token from the real `POST /v1/auth/login`.

- [x] PC3 — Step 5 / Test plan UI — The after-assertion has to prove the bounce is fixed, and as written it may not.
  On `main` the page does `router.push("/dashboard")`, and the dashboard guard then `router.replace("/login")`s once it sees
  `user == null` (`(dashboard)/layout.tsx:279-281`). A `waitForURL("**/dashboard")` passes on `main`, because the URL is
  briefly `/dashboard`. What to change, for both flows:
  - After verify, wait for an element that renders **only with a user** (e.g. the dashboard nav or user menu, or the
    partner clients heading once `isPartner` is set).
  - Then assert the URL is still `/dashboard` (or `/partner/clients`) after the layout's `getCompany` effects have resolved.
  - Mock `/v1/company` with `onboarding_completed: true` and the right `is_partner_account`. Otherwise the layout's
    onboarding check (`layout.tsx:284-305`) sends the after-run to `/onboarding` or `/partner/clients`.
  - Write down the **specific** before-run failure each flow must hit: for `ui-flow`, the "still on /dashboard"
    expectation after the verify mock was called; for `ui-flow-partner`, the 2FA form never appearing. Make the tester
    check it in `before-*-result.json`. That way a broken mock, selector or CORS problem can't pass as the "expected" before failure.

> planner: done, step 5 now waits for a user-only element and then asserts the URL stays, mocks `/v1/company` with `onboarding_completed` and `is_partner_account`; the test plan records the specific before failure per flow for the tester to check in `before-*-result.json`.

- [x] PC4 — Step 5, "an unmocked call fails the run" — Nothing enforces this today. `run-flow.mjs` only flags responses
  with status ≥ 500, plus console and page errors. It has no `requestfailed` listener and no record of unmocked URLs. Locally,
  with a backend on `:8000`, an unmocked authenticated call reaches the real API and gets a 401. `api.ts:59-64` then sets
  `window.location.href = "/login"`. That is a full reload, which the flow must never do (Q3.5), and it would mask or fake
  the bounce. What to change: each flow's `setup` registers a catch-all `context.route("**/v1/**", …)` **first**. Playwright
  runs the most recently registered matching route first, so the specific mocks registered after it win. The catch-all
  records the URL and fulfils a 599 or aborts. `run` ends with `expect(unmocked.length === 0, "unmocked: " + unmocked.join(", "))`.
  The API is cross-origin (`:3000` → `:8000`, JSON bodies, so CORS preflight). Confirm on the first before-run that
  fulfilled mocks aren't blocked by CORS. If they are, add `access-control-allow-origin: *` to the mock headers and answer `OPTIONS`.

> planner: done, step 5 now registers a catch-all `**/v1/**` route first that records unmocked URLs (599) and fails `run` if any, and checks CORS on the first before-run.

### Consider

- [x] PC5 — Test plan, route rejections — Add `POST /v1/auth/2fa/setup` and `POST /v1/auth/2fa/backup-codes` to the
  pending-token → 401 cases. These are worse than `disable`:
  - `setup` overwrites `totp_secret_enc` while `totp_enabled` stays true (`auth.py:367-370`), so the attacker picks the second factor.
  - `backup-codes` with the password returns the TOTP secret and eight fresh codes (`auth.py:475-498`), and sends no email.
  The `/me` case already proves the dependency. These two guard the routes where a bypass becomes permanent, at two lines each.
  For `setup`, also assert the stored secret is unchanged.

> planner: done, test plan now adds `POST /v1/auth/2fa/setup` (stored secret unchanged) and `POST /v1/auth/2fa/backup-codes` to the pending-token rejections.

- [x] PC6 — Test plan, partner-switch guard — A hand-made access token with a `partner_id` claim proves the allowlist
  doesn't reject that claim shape. It doesn't prove the real switch still works. If setting up a client company is cheap,
  call `GET /v1/partner/clients/{id}/switch` and use the token it returns on a `get_current_user` route. Assert 200 and the
  swapped `company_id`. Otherwise keep the hand-made token, but build it with `create_access_token(..., extra_claims={"partner_id": ...}, expire_minutes=60)`,
  exactly as `partner.py:226-231` does.

> planner: done, regression guards now call the real `GET /v1/partner/clients/{id}/switch` (setup is cheap: flip `is_partner_account` and insert a client `Company` via the `db` fixture) and assert 200 and the client `company_id` on `/me`.

- [x] PC7 — Step 1 helper / login-shape test — `exp - iat == 300` is exact only if the helper computes both claims from
  one `now`. Say so in step 1. The test also hard-codes the default, and `config.py` loads `.env` from the cwd, so a local
  `JWT_2FA_PENDING_EXPIRE_MINUTES` would break it. Assert `== settings.jwt_2fa_pending_expire_minutes * 60` instead, and
  separately assert that the default in `Settings` is 5.

> planner: done, step 1 now says `exp` and `iat` come from one `now`; the login-shape test asserts against `settings.jwt_2fa_pending_expire_minutes * 60` and separately checks the default is 5.

- [x] PC8 — Decision record — The ADR's "Rejected alternatives: single-use tokens" contradicts K10 and Q1.3. Single-use
  was **deferred** to a follow-up, not rejected. List it under "Deferred" (with the follow-up ticket) so nobody later reads
  the ADR as a decision against it. The denylist can stay under rejected.

> planner: done, decision record now lists single-use tokens under Deferred (Q1.3, K10, follow-up) and only the denylist under Rejected.

- [x] PC9 — Step 9 RUNBOOK — The backend env table lists neither `JWT_ACCESS_TOKEN_EXPIRE_MINUTES` nor
  `JWT_REFRESH_TOKEN_EXPIRE_DAYS`. Mark the new row as optional, with a default of 5, so nobody thinks Railway needs a new
  variable before deploy. Put the "users mid-2FA at deploy must re-enter their password" line in the PR description as well.

> planner: done, step 9 now marks the RUNBOOK row optional with default 5, and puts the mid-2FA re-login note in the PR description too.

## Round 2

PC1 to PC9 are resolved in the `plan.md` text, not only in the replies. PC1 is in "Fails on main" (verify cases).
PC2 is the split into fails-on-main and regression guards, with route rejections built from the real login. PC3 and PC4
are in step 5 and the UI expected-before lines. PC5 is in the rejection list. PC6 is the real switch in the guards: it
works because `get_current_partner` checks the user's own company and `/me` returns the swapped `company_id` from
`deps.py`. PC7 is in step 1 and the login-shape test. PC8 is in the decision record. PC9 is in step 9.

### Must change
(none)

### Consider
- [ ] PC10: Step 5 and the UI "Expected before failures" line. This follows from the PC3 and PC4 edits together. `run`
  throws at the first failed `expect` (`run-flow.mjs:65-77`). On the `ui-flow` before-run, the "still on /dashboard"
  expectation throws, so the closing `unmocked.length === 0` check never runs. An unmocked call in the bounce window
  would then go unnoticed by the flow itself. It still appears in `problems` as `HTTP 599 <url>`, because a fulfilled
  route fires `response`. Fix: tell the tester that a valid before-run needs the expected `error` **and** no `HTTP 599`
  entry in `problems`. Alternatively, make the catch-all also `push` into a list that `setup` prints.

Verdict: ready for /build. PC10 is optional and can be folded into the tester's before-run check.
