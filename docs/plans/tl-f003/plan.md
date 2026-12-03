# Plan: tl-f003 (2FA pending token)

**Goal:** After the password step, a 2FA user gets a `type: "2fa_pending"` JWT that only `POST /v1/auth/2fa/verify` accepts and every `get_current_user` route rejects. Both login pages finish 2FA and land the user signed in.

## Scope
- **In:**
  - A pending-token helper and setting, an allowlist in `get_current_user`, and the login and verify changes.
  - `AuthProvider.verify2FA`, which fixes the bounce back to /login (Q1.7), and a shared 2FA form.
  - A 2FA step on `/partner-login` (Q1.8).
  - Backend tests, two mocked Playwright flows, ADR-0002, and a RUNBOOK note.
- **Out:**
  - Single-use tokens, attempt caps and TOTP replay (Q1.3, follow-up).
  - Enforcing MFA for all users. Refresh rotation and access-token lifetime.
  - Limiter changes (Q2.4). Changes to SSO, Google, invite or partner-switch issuers (they keep `type: access`, Q1.1).
  - Any change to the API's request or response shape: `TokenResponse` and the `totp_token` name stay as they are (Q2.2, Q2.3).

## Steps
1. **Setting + helper.**
   - `backend/core/config.py`: add `jwt_2fa_pending_expire_minutes: int = 5` (Q1.4). `.env.example`: add `JWT_2FA_PENDING_EXPIRE_MINUTES=5` under `# JWT`.
   - `backend/core/security.py`: add `create_2fa_pending_token(user_id, expire_minutes=None)` with claims `sub`, `type: "2fa_pending"`, `exp`, `iat` only. No `company_id`, no `jti` (Q3.1).
   - Leave `create_access_token` and its `extra_claims` override untouched (Q4.1).
2. **Login + verify.** `backend/api/v1/auth.py`.
   - Login's 2FA branch calls the helper. The response is unchanged (Q2.2).
   - Verify: narrow `except Exception` to `except JWTError` (Q4.2). Then any `type != "2fa_pending"` (access, refresh-typed, or missing) → 401 `Invalid or expired 2FA token`. The other texts stay as they are (Q3.3).
3. **Allowlist.** `backend/core/deps.py` `get_current_user`: right after decode and before the user lookup, `payload.get("type") != "access"` → 401 `Invalid token` (Q2.1, Q3.2). Admin, partner and `require_growth` inherit the check.
4. **Backend tests.** New `backend/tests/test_2fa.py`, with cases under **Test plan** (Q4.3, Q4.4).
5. **UI flows, written before any frontend change** so the before-run hits today's code (Q1.7).
   - Files: `docs/plans/tl-f003/ui-flow.mjs` and `ui-flow-partner.mjs` (Q3.6). The runner and CI changes are already on this branch (`6602fb7`).
   - Mock with `context.route` (Q3.4, K16). Login returns `totp_token` (Q2.3). Mock verify, `/v1/auth/me`, `/v1/company`, and every `/v1` call the landing page makes: an unmocked call fails the run.
   - Never reload after verify (Q3.5).
6. **Provider + shared form.**
   - `frontend/components/auth-provider.tsx`: add `verify2FA(token, code)`, which calls `api.verify2FA` and then `setUser(await api.me())` (Q4.5).
   - New `frontend/components/two-factor-form.tsx` with props `code`, `error`, `loading`, `onSubmit` and `onBack` (Q4.6).
7. **/login.** `frontend/app/(auth)/login/page.tsx`: use the form and `useAuth().verify2FA`. Back clears `totpToken` as well (Q4.6).
8. **/partner-login.** `frontend/app/(auth)/partner-login/page.tsx`:
   - Add the 2FA branch with the same form.
   - After verify, run the same partner check and redirect (Q4.7).
   - Replace `api.logout()` with `useAuth().logout()` on both paths (Q4.7).
9. **Docs.**
   - Write `docs/decisions/0002-2fa-pending-token.md` from the template (Q4.8).
   - Append K19 to `docs/knowledge/decisions.md` ("how is the half-logged-in 2FA state represented", source ADR-0002). K10 to K18 already exist.
   - `docs/RUNBOOK.md`: add a `JWT_2FA_PENDING_EXPIRE_MINUTES` row to the backend env table, and a short note that users in the middle of 2FA at deploy time must re-enter their password (Q1.6).
   - Don't edit `docs/knowledge/auth.md` here. It goes through `/ship`'s knowledge proposal.

## Risks
- **Auth (main risk):**
  - The allowlist rejects any token without `type: access`. Q1.1 shows every issuer sets it, including the partner switch.
  - A regression guard test covers the partner-switch token.
  - Step 3 must reject before the user lookup and before the `company_id` swap.
- **Tenancy:** the pending token has no `company_id`. Verify mints from `user.company_id` (Q3.1).
- **Secrets:**
  - Never log tokens, codes or emails (K6, K8).
  - The new setting goes through `config.py` only.
  - Tests patch the 2FA email senders, so they never send real mail (Q4.3).
- **Deploy:** backend and frontend deploy separately, and the API shape is unchanged, so either can ship first (Q1.5). There is no transition window (Q1.6).
- **Behaviour other code depends on:**
  - `test_rate_limit.py`'s `_wrong_type_token` depends on the `extra_claims` override, which is why `create_access_token` stays as it is (Q4.1).
  - The 401 texts don't change (K15).
- **Accepted residual risk:** a pending token can be reused until it expires. The only limit is 10/minute per IP, and that IP may be the proxy's (Q1.3).
- **Migrations:** none.

## Test plan
- **`test_2fa.py` (each case fails on `main`):**
  - Fixture: register → `/2fa/setup` → `/2fa/enable` with `pyotp`, with the email senders patched (Q4.3).
  - Login shape: `requires_2fa`, empty access and refresh tokens, `type == "2fa_pending"`, `exp - iat == 300`.
  - A pending token → 401 on `GET /v1/auth/me`, on `POST /v1/auth/2fa/disable` with the real password (2FA stays on), on `GET /v1/org/invites` and on `GET /v1/partner/clients`.
  - Verify → 401 for an access token, an expired pending token (`expire_minutes=-1`), a token with no type, and a token signed with the wrong key.
  - Success with TOTP. Success with a backup code, and reusing that backup code → 401.
- **Regression guards (pass before and after):** non-2FA login, refresh, and an access token with a `partner_id` claim on `/me`.
- **Commands:** `cd backend && pytest tests/ -q && ruff check .` and `cd frontend && npx tsc --noEmit && npm run build`.
- **UI:** run `node .claude/skills/ui-check/run-flow.mjs <flow> --label before` and `--label after` for both flows, on desktop and mobile.
  - Before: `ui-flow` is expected to bounce to /login after verify, and `ui-flow-partner` to fail at the 2FA step.
  - After: both flows end on `/dashboard` (or `/partner/clients`). `ui-flow` also covers login without 2FA and the Back button.

## Decision record
ADR-0002 `docs/decisions/0002-2fa-pending-token.md`:
- A separate token type, `2fa_pending`, and an allowlist in `get_current_user`.
- Stateless, 5 minutes, set by a setting.
- No transition window.
- Rejected alternatives: single-use tokens and a denylist.

The register rows are K10 to K18 (already added) plus K19 in step 9.

## Follow-ups
- A ticket for single-use pending tokens, per-user attempt caps and TOTP replay protection (Q1.3, K10).
- Tell the owner that the audit report's auth section (RS256, 15 minutes, blacklist, lockout) doesn't match the code. Don't edit the report (K5, K18).
- `/ship` proposes the `docs/knowledge/auth.md` update.
