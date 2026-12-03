# tl-f003 review, round 2 (correctness reviewer)

Diff: `git diff 4573316..HEAD` (commit `e5602a7`: after-run screenshots and JSON, re-run before-partner, extended
`ui-flow-partner.mjs`, `test-report.md`). No backend or frontend code changed since round 1
(`git diff --name-only 4573316..HEAD -- backend frontend` is empty), so my round-1 code findings still apply as written.

## Verdict: clean

## Round-1 items
- [x] Must-fix: docs/plans/tl-f003/screenshots/ after-run missing. **Fixed.**
  - `after-login-2fa-result.json`: desktop and mobile both `ok: true`, `error: null`, `problems: []`.
  - `after-partner-login-2fa-result.json`: the same on both devices.
  - No `HTTP 599` in either file. Both flows end with `expect(state.unmocked.length === 0)`.
  - Screenshots are present for every step on both devices. I opened `after-partner-login-2fa-desktop-06-partner-after-verify.png`:
    `/partner/clients` with the "Clients" heading and `partner@example.com` in the sidebar. I also opened
    `after-partner-login-2fa-mobile-03-nonpartner-rejected.png`: the partner-only banner, the password form, and no overflow.
- [x] Nice-to-have: partner-login/page.tsx:34-44, non-partner rejection path untested. **Fixed.**
  - Scenario A in `ui-flow-partner.mjs` checks everything I asked for:
    - the partner-only error is visible;
    - `access_token` and `refresh_token` are both null in localStorage;
    - `POST /v1/auth/logout` is called exactly once, with the verified session's refresh token;
    - the path is still `/partner-login`;
    - the password form is back and the code form is gone.
  - The overrides return `route.fallback()` for any request that isn't the non-partner's, and `installMocks` (which
    holds the catch-all) runs first, so PC4 still holds.
  - Removing the `logout()` call at page.tsx:39 would leave the tokens stored and the logout count at 0, so the scenario
    would fail.
  - Gap (the tester also notes it): the flow can't tell the provider's `logout()` from `api.logout()`, because the
    two differ only in in-memory `user`. I accept that; it needs a component test the frontend doesn't have.
- [ ] Nice-to-have: partner-login/page.tsx:72-73, login/page.tsx:68-70, `getCompany()` failing after verify. **Still open.**
  No code changed. It's pre-existing behaviour, not blocking, and a follow-up candidate.

## Must-fix
(none)

## Nice-to-have
- [ ] backend/tests/test_2fa.py:106-109: `test_pending_expiry_setting_defaults_to_5_minutes` sits under the
  "Fails on main" header, so the file reads 12/6. The verified split against `0062678` is 11/7 (test-report.md).
  **Not must-fix.**
  - The header follows plan.md line 68 word for word ("Separately, `Settings` default is 5" under "Fails on main").
  - The test does fail on a literal `main`, where the field doesn't exist.
  - The test still guards the default that the "no Railway change" claim depends on.
  - Only the label is affected, not what the tests prove. Optional fix: add a one-line comment on the test ("fails on
    main: field absent; not behaviour-dependent"), or move it under the guards.

## What I checked in e5602a7
- **Scenario A mocks:**
  - The non-partner verify answers 401 for any pending token except the latest, which mirrors the real verify.
  - `/v1/org/company` returns `is_partner_account: false` only for the non-partner's bearer.
  - The logout recorder falls through to the base 204 mock.
- **Scenario B** is unchanged apart from three added checks: the code field is empty, there is no second logout, and
  the `/me` pending-token check covers both users.
- **Before re-run:** `before-partner-login-2fa-result.json` changes only the step-01 file name. Its failure is still
  the expected one (no 2FA step, "Not authenticated"), with only the dev-mode CSP console noise in `problems`.
- **test-report.md:** the commands, the 11/7 split and the "couldn't test" notes all match the diff.
  `npm run build` wasn't re-run by the tester. It relies on /build's build of the same, unchanged frontend, which served the after-run.
- **Commit hygiene:** no attribution trailers in `4573316..HEAD`. No tokens, real emails or secrets in the new mocks or
  screenshots; all addresses are `@example.com` and the tokens are fake.
- I didn't run pytest this round, because no backend code changed.
