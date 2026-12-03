# Knowledge proposal from tl-f003

Proposed by `/ship`. **Not applied.** A human approves before any of this lands in `docs/knowledge/`.
(`decisions.md` already has K10–K19 from the grill and ADR-0002; those are added as they happen.)

## `docs/knowledge/auth.md`
```diff
 - **`get_current_user`** decodes the bearer token, loads the user by `sub` and returns 401 `Invalid token` / `User not found`.
-  It does **not** check the `type` claim. `backend/core/deps.py:17-43`
+  It accepts only `type: "access"`; anything else (pending, missing type) is 401 `Invalid token` before the user lookup.
+  `backend/core/deps.py` (ADR-0002)
 ...
-- If `user.totp_enabled`, login returns `requires_2fa: true` and a `totp_token` instead of real tokens.
-  That `totp_token` is a normal access token with a 5-minute expiry (`auth.py:136-143`). Harness task `tl-f003` ...
+- If `user.totp_enabled`, login returns `requires_2fa: true` and a `totp_token` (field name unchanged) that is a
+  **`2fa_pending`** JWT: claims `sub`, `type`, `iat`, `exp` only, life `jwt_2fa_pending_expire_minutes` (default 5).
+  Stateless and reusable until it expires (K10). `create_2fa_pending_token` in `backend/core/security.py`; ADR-0002
-- `POST /v1/auth/2fa/verify` takes `totp_token` + `code`, ...
+- `POST /v1/auth/2fa/verify` accepts **only** a `2fa_pending` token (anything else → 401 `Invalid or expired 2FA token`),
+  then a TOTP or backup code, then issues access + refresh tokens.
-- Frontend: `lib/api.ts:98-117` (`login`, `verify2FA`), `app/(auth)/login/page.tsx` shows the code step.
+- Frontend: `useAuth().verify2FA` sets the provider's user after verify (fixes the bounce to /login).
+  Both `/login` and `/partner-login` render `components/two-factor-form.tsx`. The pending token lives only in React state.
```

## New lessons for the harness (from this run)
- **Parallel reviewers need separate test databases.** Two reviewers ran pytest at once against `tracelayer_test` and one saw
  transient "users table doesn't exist" errors. Proposal: `/build` gives each panel seat its own `TEST_DATABASE_URL` (e.g. `tracelayer_test_rev`, `tracelayer_test_sec`).
- **UI flows run against a production build.** In `next dev`, `@vercel/analytics` and speed-insights debug scripts are blocked by
  the CSP and log console errors that fail every flow. Proposal: the `ui-check` skill says "run after-runs on `next build && next start`" (CI already does).
- **The security reviewer conflated `tl-f003` with the audit report's TL-F003.** Proposal: task ids for audit-derived work use the
  audit id only when it is that finding; otherwise a distinct prefix (e.g. `tl-h003`). Add to `docs/knowledge/index.md` rules.
- **"Fails on main" needs proof, not a label.** The plan challenger caught three planned tests that would have passed on main;
  the implementer and reviewer then proved the split by mutating scratch copies. Keep this as a required line in `test-report.md`.
