# tl-f003 grill

## Open human questions
- [x] Q3.6 — Partner 2FA flow: separate `ui-flow-partner.mjs` (needs CI pattern + runner naming tweak), one combined flow, or local only? — suggested: separate file + small CI/runner tweak (0.55: coverage/scope choice; recommendation conflicts with CI pattern) → **human:** separate `ui-flow-partner.mjs`; widen the CI pattern to `ui-flow*.mjs` and put the flow name in the runner's output names (harness change in PR #4)
- [x] Q1.3 — Pending token: stateless and reusable until expiry, or single-use (stored jti, attempt cap)? — suggested: stateless, follow-up ticket for single-use, attempt caps and TOTP replay (0.6: risk/scope decision, no ADR covers it) → **human:** stateless; follow-up ticket for single-use, attempt caps and TOTP replay
- [x] Q1.4 — Pending-token lifetime and where it's set? — suggested: 5 min, new setting `jwt_2fa_pending_expire_minutes` (0.6: product/risk decision) → **human:** 5 minutes, new setting `jwt_2fa_pending_expire_minutes` (default 5)
- [x] Q1.6 — Accept that users mid-2FA at deploy time must re-enter their password (no transition window)? — suggested: yes, at most 5 minutes of logins (0.6: user-facing risk) → **human:** accepted, no transition window
- [x] Q1.7 — Does a 2FA user bounce back to /login after verify today (AuthProvider.user never set)? — suggested: probably yes; confirm with the Playwright before-run (0.78: read from code, not run) → **human:** fix the bounce in this ticket; the tester confirms it with the Playwright before-run
- [x] Q1.8 — Fix /partner-login's missing 2FA branch in this ticket? — suggested: no, follow-up ticket (0.6: scope decision) → **human:** fix /partner-login's 2FA step in this ticket too

## Context

### Requirement
- Source: raised at the tl-f001 plan checkpoint ("the 2FA `totp_token` is a full access token (`auth.py:137`)"). `docs/plans/tl-f003/ticket.md:4-5`; `docs/plans/tl-f001-rate-limit-logging/plan.md:24`, `:50`
- Ask: issue a single-purpose `2fa_pending` token (own type, short expiry), accepted only by `POST /v1/auth/2fa/verify`, rejected everywhere else in `get_current_user`, and have the frontend 2FA step use it. `docs/plans/tl-f003/ticket.md:7-11`
- Not the audit report's TL-F003 ("MFA not enforced for non-admin standard user accounts", findings register). `docs/plans/tl-f003/ticket.md:13-14`; `docs/TraceLayer_Security_Audit_Report.md:640`, `:646`
- Problem: with only the password, `POST /v1/auth/login` hands out a JWT that every `get_current_user` route accepts for 5 minutes. `docs/plans/tl-f003/ticket.md:17-19`
- Acceptance criteria: pending `type`, short expiry, no access/refresh token on 2FA login; 401 on every `get_current_user` route; verify accepts only a pending token and rejects an access token or an expired pending token with 401; valid pending token + TOTP or backup code still logs in; frontend uses the pending token, with an automated Playwright flow on desktop and mobile; backend tests; an ADR. `docs/plans/tl-f003/ticket.md:22-28`
- Out of scope: enforcing MFA for all users; refresh-token rotation, logout-everywhere, access-token lifetime; SSO, Google OAuth and partner-switch flows except that they keep working. `docs/plans/tl-f003/ticket.md:31-33`
- How bad the gap is: with the password and the 5-minute token, an attacker can call `POST /v1/auth/2fa/disable`, which needs only `get_current_user` plus the password, and so remove 2FA for good. `backend/api/v1/auth.py:403-416`

### Current user flow (2FA user, `/login`)
1. The user submits email and password. `LoginPage.handleSubmit` calls `useAuth().login` → `api.login` → `POST /v1/auth/login` with `auth=false`. `frontend/app/(auth)/login/page.tsx:41-46`; `frontend/components/auth-provider.tsx:33-35`; `frontend/lib/api.ts:98-103`
2. The backend checks the password (wrong email or password → 401 `Invalid credentials`). `backend/api/v1/auth.py:130-133`
3. If `user.totp_enabled`, the backend mints `totp_token = create_access_token(sub, company_id, expire_minutes=5)` and returns `TokenResponse(access_token="", refresh_token="", requires_2fa=True, totp_token=...)`. `backend/api/v1/auth.py:135-143`
4. That token has `type: "access"`, because `create_access_token` always sets it. `backend/core/security.py:30-35`
5. `api.login` returns `{requires_2fa, totp_token}` without storing tokens. The page keeps `totp_token` in React state only (not localStorage) and shows the code form. `frontend/lib/api.ts:104-106`; `frontend/app/(auth)/login/page.tsx:23-25`, `:47-51`, `:153-207`
6. The user enters a 6-8 character TOTP or backup code. The page calls `api.verify2FA(totpToken, code)` → `POST /v1/auth/2fa/verify` `{totp_token, code}` with `auth=false`, so a 401 there shows `detail` instead of triggering refresh or redirect. `frontend/app/(auth)/login/page.tsx:62-71`, `:172-184`; `frontend/lib/api.ts:59-65`, `:70`, `:111-118`
7. Verify decodes the token with `decode_access_token` (signature and expiry only; any exception → 401 `Invalid or expired 2FA token`). It does **not** check `type`. `backend/api/v1/auth.py:430-433`; `backend/core/security.py:41-42`
8. Verify loads the user by `sub` (→ 401 `Invalid 2FA state` if missing or 2FA off), accepts a TOTP code (`valid_window=1`) or consumes a backup code, and otherwise returns 401 `Invalid authentication code`. `backend/api/v1/auth.py:435-459`
9. On success, verify issues a normal access token + refresh token, writes a `user.login` audit entry and returns `TokenResponse`. `api.verify2FA` stores both. `backend/api/v1/auth.py:461-472`; `frontend/lib/api.ts:117`
10. The page calls `api.getCompany()` and `router.push`es to `/dashboard` or `/partner/clients`. It does not set `AuthProvider`'s `user`: only `login()` and the on-mount `me()` do that. `frontend/app/(auth)/login/page.tsx:67-69`; `frontend/components/auth-provider.tsx:26-38`
11. `AuthProvider` is mounted once, in the root layout. The dashboard layout redirects to `/login` when `user` is null. Whether step 10 therefore bounces back to `/login` is not verified. `frontend/app/layout.tsx:191`; `frontend/app/(dashboard)/layout.tsx:199`, `:279-281`
12. "Back to login" returns to the password form. It clears the code and the error but not `totpToken`. `frontend/app/(auth)/login/page.tsx:200-206`
- Side path: `/partner-login` calls `login()` and then `api.getCompany()` with no 2FA branch. For a 2FA user there is no stored token, so `request` throws `Not authenticated`. `frontend/app/(auth)/partner-login/page.tsx:24-29`; `frontend/lib/api.ts:47-49`
- Rate limit: verify and login are each limited to `10/minute`, keyed by client IP, which behind Railway's proxy may be the proxy's address. `backend/api/v1/auth.py:128`, `:424`; `backend/core/limiter.py:18`; `docs/RUNBOOK.md:326-328`

### Components and files touched
**Backend**
- `backend/core/security.py:21-38`: `create_access_token`. It sets `type: "access"` (`:34`), and `extra_claims` is applied after that, so it can override `type` (`:36-37`).
- `backend/core/security.py:41-42`: `decode_access_token`, which checks signature + `exp` only (HS256, `settings.secret_key`).
- `backend/core/deps.py:17-43`: `get_current_user`. It decodes (`:22-25`), loads the user by `sub` (`:27-31`) and swaps `company_id` from the token (`:36-41`). There is no `type` check.
- `backend/core/deps.py:46-62` and `backend/core/plan_gate.py:12-26`: `get_current_admin`, `get_current_partner` and `require_growth` all build on `get_current_user`.
- `backend/core/limiter.py:30-52`: `_tenant_from_request` already ignores any token whose `type != "access"` (`:46`). `rate_limit` is a no-op when `APP_ENV=test` (`:23-27`).
- `backend/api/v1/auth.py:127-157`: login. The 2FA branch is at `:135-143`.
- `backend/api/v1/auth.py:423-472`: `2fa/verify`.
- `backend/api/v1/auth.py:351-420`: `2fa/setup`, `2fa/enable` and `2fa/disable`, all on `get_current_user`. These are the routes that matter most to reject a pending token on.
- `backend/schemas/auth.py:23-28`: `TokenResponse` (`access_token: str`, `refresh_token: str`, `requires_2fa`, `totp_token`). It is also the response model of register, refresh and verify (`backend/api/v1/auth.py:33`, `:160`, `:423`).
- `backend/schemas/auth.py:76-78`: `TwoFAVerifyRequest` (`totp_token`, `code`).
- `backend/core/config.py:8`: `jwt_access_token_expire_minutes = 30`. There is no setting for the 2FA token's life; it is hard-coded as `5` at `backend/api/v1/auth.py:137`.
- Only three places decode our JWT: `backend/core/deps.py:23`, `backend/core/limiter.py:40` and `backend/api/v1/auth.py:431`. The only other `jwt.decode` is for third-party OIDC ID tokens. `backend/services/sso_service.py:81-95`
- Other access-token issuers, which must keep working: register `backend/api/v1/auth.py:92`, refresh `:178`, Google `backend/api/v1/auth_google.py:122`, SSO `backend/api/v1/auth_sso.py:196`, invite `backend/api/v1/org.py:238`, and the partner switch (`partner_id` extra claim, 60 min) `backend/api/v1/partner.py:226-231`.
- API-key ingest auth hashes the bearer value and looks it up in `api_keys`. It doesn't decode JWTs. `backend/api/v1/ingest.py:28-55`

**Frontend**
- `frontend/lib/api.ts:98-109` (`login`) and `:111-118` (`verify2FA`). The types use `totp_token`.
- `frontend/components/auth-provider.tsx:12`, `:33-38`: the `login` signature returns `{requires_2fa, totp_token}`.
- `frontend/app/(auth)/login/page.tsx:23-25`, `:41-75`, `:153-207`: the 2FA state, the handlers and the code form.
- `frontend/app/(auth)/partner-login/page.tsx:19-40`: has no 2FA handling (see the side path above).
- There is no Next.js `middleware.ts`, and nothing in the frontend decodes JWTs (`ls frontend/`; grep for `atob`/`jwt` in `app`, `lib`, `components`, `hooks` found nothing).

**Tests and CI**
- No 2FA tests exist. `backend/tests/test_auth.py:1-135` covers register, login, me, refresh and logout only.
- Fixtures: `client`, `db` (rollback per test), `register`, `auth_headers`. `backend/tests/conftest.py:98-157`. `APP_ENV=test` is set at `:37`.
- Existing token-type test pattern: a `type: "refresh"` token is built via `extra_claims`. `backend/tests/test_rate_limit.py:115-116`
- `pyotp==2.9.0` and `python-jose==3.3.0` are already dependencies. `backend/requirements.txt:9`, `:24`. There is no time-freezing library in the dev deps. `backend/requirements-dev.txt:1-4`
- CI runs pytest against Postgres 15. `.github/workflows/test.yml:15-20`, `:50-53`
- The Playwright flow goes in `docs/plans/<id>/ui-flow.mjs`. The skill's example mocks login with a `pending_token` field, which is not today's `totp_token`. `.claude/skills/ui-check/SKILL.md:33-40`

**Migrations**
- None needed for a stateless token type. No source found for any existing table of issued JWTs.

**Deploy**
- The frontend (Vercel) and the backend (Railway) deploy separately. `docs/RUNBOOK.md:30-31`

**Docs**
- `docs/knowledge/auth.md:10-11` and `:16-19` describe the current token and the missing `type` check, so they will be stale after this change (changes go through `/ship`'s knowledge proposal, `docs/knowledge/index.md:18`).
- `docs/RUNBOOK.md:323` already documents that the limiter checks `type: access`.

### Related decisions
- K7: `type: "access"` is the claim that tells an access token apart from other tokens, and the limiter rejects any other type. `docs/knowledge/decisions.md:15`
- K6: UUIDs may be logged; tokens, emails and request bodies may not. `docs/knowledge/decisions.md:14`
- K8: never log request headers, because they hold the bearer token. `docs/knowledge/decisions.md:16`
- K9: UI changes are checked with an automated Playwright flow on desktop and mobile, never a manual checklist. `docs/knowledge/decisions.md:17`
- K5: don't edit the audit report. Record fixes in the RUNBOOK and the PR. `docs/knowledge/decisions.md:13`
- ADR-0001 (harness, task folder, human merge). `docs/decisions/0001-ai-harness.md`. ADRs present: `0000-template.md` and `0001-ai-harness.md` only (`ls docs/decisions`).
- Definition of done: a lasting design choice gets an ADR and a `decisions.md` row. `AGENTS.md` → Definition of done, item 5
- Auth convention: routes use `Depends(get_current_user)`; errors use human-readable `detail`. `AGENTS.md` → Conventions
- No existing ADR or `decisions.md` row covers 2FA or pending tokens: no source found.

## Decision tree
| Node | Question | Depends on | Status |
|---|---|---|---|
| D1 | Pending token single-use or stateless? | – | settled: stateless (Q1.3, human) |
| D2 | Pending-token claims | D1 | settled: sub, type, exp, iat (Q3.1) |
| D3 | Lifetime, constant or setting | – | settled: 5 min setting (Q1.4, human) |
| D4 | Mint/decode API | D2 | settled: dedicated helper, inline checks, `JWTError` (Q4.1, Q4.2) |
| D5 | Which layer rejects it on normal routes | D6, D7 | settled: allowlist in `get_current_user` (Q2.1) |
| D6 | Does every token `get_current_user` accepts today carry `type: access`? | – | settled (Q1.1) |
| D7 | Any other consumer of our HS256 JWT? | – | settled (Q1.2) |
| D8 | 401 `detail` texts per case | D5 | settled: reuse existing texts (Q3.2, Q3.3) |
| D9 | API contract | D10 | settled: unchanged shape, `totp_token` name (Q2.2, Q2.3) |
| D10 | Do frontend and backend deploy separately? | – | settled (Q1.5) |
| D11 | Reject old-style tokens at deploy, no transition window? | – | settled: yes (Q1.6, human) |
| D12 | Frontend changes | D8, D9, D14a | settled: `AuthProvider.verify2FA`, shared form (Q4.5, Q4.6) |
| D13 | Does a 2FA user reach /dashboard after verify today? | – | settled: treat as broken, fix it; before-run confirms (Q1.7, human) |
| D14a | Fix the missing `AuthProvider.user` after verify here? | D13 | settled: yes (Q1.7, human) |
| D14b | Add 2FA to /partner-login here? | – | settled: yes (Q1.8, human) |
| D15 | Backend test strategy | D3, D4, D5 | settled (Q4.3, Q4.4) |
| D16 | Playwright flow: mocked API or real backend; field name | D9, D14a | mocked, `totp_token` (Q3.4, Q3.5); separate partner flow file (Q3.6, human) |
| D17 | ADR number and content | – | settled (Q1.9, Q4.8) |
| D18 | Limiter change needed? | – | settled: no (Q2.4) |
| D19 | Where /partner-login sends a 2FA user after verify | D12, D14b | settled: same check and redirect (Q4.7) |

## Q&A
| # | Question | Recommended | Answer | Source | Score | Accepted by |
|---|---|---|---|---|---|---|
| Q1.1 | Does every token `get_current_user` accepts today carry `type: "access"`? | yes → allowlist is safe | Yes. All JWTs come from `create_access_token`, which hard-sets `type`; the only non-test `extra_claims` is `partner_id`. Allowlisting `type == "access"` rejects no valid token. | `backend/core/security.py:21-38`; issuers `auth.py:92,137,145,178,461`, `auth_google.py:122`, `auth_sso.py:196`, `org.py:238`, `partner.py:226-231`; `limiter.py:46`; K7; commit `dbc022a` | 0.93 | agent |
| Q1.2 | Does anything besides `get_current_user`, the limiter and verify accept our HS256 JWT? | no | No. Ingest hashes an API key; public token routes compare random DB tokens; SSO decodes third-party OIDC tokens; no middleware reads Authorization. | `deps.py:23`, `limiter.py:40`, `auth.py:431`, `ingest.py:28-55`, `training.py:324-327`, `audit_engagements.py:163-170`, `vendor_questionnaires.py:163-170`, `sso_service.py:81-95`, `main.py:162-171` | 0.92 | agent |
| Q1.3 | Single-use or stateless pending token? | stateless + follow-up | No source decides. No jti table, no per-user lockout in code (the audit report claims one; code wins); 10/minute per IP, maybe the proxy IP. | `limiter.py:17`, `auth.py:128,424,445`, `RUNBOOK.md:326-328`, audit report `:294` | 0.6 | human |
| Q1.4 | Lifetime and where set? | 5 min, new setting | No source decides. Today 5 min hard-coded; only lifetime setting is `jwt_access_token_expire_minutes`. | `auth.py:137`, `config.py:8-9`, `ticket.md:9` | 0.6 | human |
| Q1.5 | Do frontend and backend deploy separately? | yes → keep API shape | Yes: Vercel and Railway, each auto-deploys from main; open tabs keep old bundles. Keep the `totp_token` request/response shape; the frontend never decodes JWTs. | `RUNBOOK.md:30-31,202-204,217-219`, `schemas/auth.py:23-28,76-78`, `api.ts:98-118` | 0.85 | agent |
| Q1.6 | No transition window at deploy? | yes | No source decides. Impact: only users who logged in in the 5 minutes before deploy; they see "Invalid or expired 2FA token" and go back to login. | `auth.py:137,430-433`, `login/page.tsx:24,62-71,200-206`, `api.ts:59-70` | 0.6 | human |
| Q1.7 | Does a 2FA user bounce to /login after verify today? | probably; confirm by running | From code, yes: `AuthProvider.user` stays null, the dashboard guard replaces to /login. Not run. | `auth-provider.tsx:26-38`, `login/page.tsx:62-69`, `api.ts:111-118`, `app/layout.tsx:191`, `(dashboard)/layout.tsx:199,279-281`, `(partner)/layout.tsx:18-26` | 0.78 | human |
| Q1.8 | Fix /partner-login's 2FA here? | no, follow-up | No source decides. It breaks for 2FA users today; the ticket's scope is ambiguous on it. | `partner-login/page.tsx:19-40`, `api.ts:47-49`, `ticket.md:26,30-33` | 0.6 | human |
| Q1.9 | ADR number? | ADR-0002 | ADR-0002: only 0000 and 0001 exist on any branch. | `docs/decisions/`, `git ls-tree` on all branches | 0.90 | agent |

| Q2.1 | Type check as an allowlist (`type != "access"`, incl. missing → 401) in `get_current_user`, right after decode? | yes | Yes. Check before the user lookup (`deps.py:27`); `get_current_admin`/`get_current_partner`/`require_growth` inherit it. Note: `extra_claims` is applied after `type` (`security.py:36-37`), so the pending token needs an explicit type, best via a dedicated helper. | `deps.py:22-31,46-60`, `security.py:30-38`, `limiter.py:46-47`, K7, Q1.1 | 0.88 | agent |
| Q2.2 | Keep the 2FA login response `TokenResponse(access_token="", refresh_token="", requires_2fa=True, totp_token=…)` unchanged? | yes | Yes. Only the claims inside `totp_token` change; old bundles read `requires_2fa` + `totp_token`. | `auth.py:135-143`, `schemas/auth.py:23-28`, `api.ts:98-109`, `login/page.tsx:47-48`, Q1.5 | 0.90 | agent |
| Q2.3 | Keep the field name `totp_token` (no `pending_token` alias)? | yes | Yes. Only `totp_token` is used in backend and frontend; the skill's `pending_token` is an illustrative mock. The ui-flow mock must return `totp_token`. | `schemas/auth.py:28,76-78`, `api.ts:105,114`, `login/page.tsx:47`, `ui-check/SKILL.md:39` | 0.90 | agent |
| Q2.4 | Does the limiter need a change for pending tokens? | no | No. Buckets are keyed by IP only; tenant fields only appear in the 429 log, and non-access tokens already give `(None, None)`. | `limiter.py:18,46-47,70-84`, `test_rate_limit.py:115-142` | 0.92 | agent |
| Q3.1 | Pending-token claims? | `sub`, `type: "2fa_pending"`, `exp`, `iat`; no `company_id`, no `jti` | Yes. Verify reads only `sub` and mints from `user.company_id`; stateless means no `jti`. Needs its own helper, since `create_access_token` requires `company_id` and lets `extra_claims` overwrite `type`. | `auth.py:435-439,461`, `security.py:21-38`, `deps.py:36-41`, Q1.3 | 0.86 | agent |
| Q3.2 | `get_current_user` with a non-access type → 401 `Invalid token`? | yes, same text | Yes. Same text as any decode failure; users never see it (authenticated 401 → refresh → /login). Real refresh tokens are opaque strings, not JWTs. | `deps.py:22-31`, `api.ts:59-64`, `security.py:45-49`, `test_rate_limit.py:115-116` | 0.87 | agent |
| Q3.3 | Verify: access/refresh-type/missing-type/expired → 401 `Invalid or expired 2FA token`; other texts unchanged? | yes | Yes. Same text as today's decode failure; the login page shows `detail` as is; no frontend code matches on these strings. | `auth.py:430-439,457-459`, `api.ts:59-70`, `login/page.tsx:62-71` | 0.88 | agent |
| Q3.4 | Mock the API in `ui-flow.mjs`? | mocked | Mocked: the skill supports `context.route`; the CI UI-flows job runs the frontend without a backend. Mock `totp_token` and `/v1/company`. | `ui-check/SKILL.md:37-40,64-65`, `test.yml` ui-flows job, `login/page.tsx:67-69`, K9 | 0.88 | agent |
| Q3.5 | Can a mocked flow reproduce the D13 bounce? | yes | Yes: `me()` throws client-side without a token and `AuthProvider` doesn't re-run `me` after a client-side push; the guard depends only on `useAuth`. The flow must not reload after verify, or the bug hides. | `api.ts:47-49`, `auth-provider.tsx:26-38`, `app/layout.tsx:191`, `(dashboard)/layout.tsx:199,279-285`, `usePlan.ts:16-23` | 0.80 | agent |
| Q3.6 | Separate `ui-flow-partner.mjs` for /partner-login? | yes | CI only runs `docs/plans/*/ui-flow.mjs` (`test.yml:100`) and two flows in one folder overwrite `<label>-result.json` (`run-flow.mjs:83`). Options: one combined flow, a separate file plus a CI/runner tweak, or local only. | `run-flow.mjs:21-31,83`, `test.yml:100`, `partner-login/page.tsx:24-37`, `(partner)/layout.tsx:24-35` | 0.55 | human |
| Q4.1 | Dedicated `create_2fa_pending_token(user_id, expire_minutes=None)`; leave `create_access_token`'s `extra_claims` alone? | yes | Yes, plus a new `jwt_2fa_pending_expire_minutes: int = 5` setting. `_wrong_type_token` relies on the `extra_claims` override. Login's 2FA branch calls the helper. | `security.py:21-38`, `config.py:8-9`, `test_rate_limit.py:115-116`, `auth.py:135-143`, Q1.4, Q3.1 | 0.88 | agent |
| Q4.2 | Inline type checks at both sites; narrow verify's `except Exception` to `except JWTError`? | yes | Yes. Ran installed python-jose 3.3.0: `jwt.decode` raises only `JWTError` subclasses for any string and always returns a dict; non-strings can't reach it (str schema → 422; HTTPBearer passes str). | `jose/jwt.py:56,143-155,184-185,222-231,314`, `jose/exceptions.py:17-25`, `deps.py:22-25`, `auth.py:430-433`, `schemas/auth.py:76-78` | 0.92 | agent |
| Q4.3 | Build the 2FA user in tests via the real API (register → setup → enable with pyotp)? | yes | Yes, fixture in new `backend/tests/test_2fa.py`. Patch `api.v1.auth.send_2fa_enabled_email`/`send_2fa_disabled_email`: conftest doesn't mock email and config loads `.env` from the cwd. | `auth.py:351-400`, `email_service.py:82-86`, `config.py:21,70-71`, `conftest.py:37-50,146-157` | 0.88 | agent |
| Q4.4 | Test cases (pending 401 on me/disable/admin/partner routes; verify 401 for access/expired/no-type/wrong-key; TOTP + backup success, backup reuse 401; login response shape)? | yes | Yes. Admin route `GET /v1/org/invites`, partner route `GET /v1/partner/clients` (register with `account_type: "partner"`). Disable test sends the real password and asserts 2FA stays on. `exp - iat == 300`. | `org.py:147-149`, `partner.py:90-92`, `auth.py:52-56,202,403-416,446-469`, `test_rate_limit.py:100-116`, `ticket.md:22-28` | 0.87 | agent |
| Q4.5 | `AuthProvider.verify2FA` → `api.verify2FA` then `setUser(await api.me())`; both pages use it? | yes | Yes, same pattern as `login()`; fixes the D13 bounce without a reload. | `auth-provider.tsx:9-17,33-38`, `login/page.tsx:62-69`, `api.ts:111-118` | 0.87 | agent |
| Q4.6 | Shared `components/two-factor-form.tsx`; Back also clears `totpToken`? | yes | Yes, props code/error/loading/onSubmit/onBack; each page's onBack clears the token too. | `login/page.tsx:22-25,153-207`, `components/` naming | 0.80 | agent |
| Q4.7 | /partner-login after verify: same partner check and redirect; logout via `useAuth().logout()`? | yes | Yes. `api.logout()` leaves the provider's `user` set; `useAuth().logout()` clears it. Also fixes the same stale state on the password path. | `partner-login/page.tsx:11,24-35`, `auth-provider.tsx:36,45-50`, `api.ts:136-142,297-299` | 0.86 | agent |
| Q4.8 | ADR-0002 content and a `decisions.md` row? | yes | Yes: `docs/decisions/0002-2fa-pending-token.md` from the template; all content maps to settled answers. `knowledge/auth.md` goes stale → `/ship` knowledge proposal. | `0000-template.md`, `0001-ai-harness.md`, `decisions.md`, `AGENTS.md` DoD, `auth.md:6-19` | 0.86 | agent |
Answerer note: `docs/TraceLayer_Security_Audit_Report.md:286-294` describes RS256, 15-minute access tokens, a token blacklist and lockout; the code has HS256, 30 minutes and neither. Per K5 the report isn't edited; raise it with the owner.

## Totals
| Round | Asked | Auto-answered (avg score) | Sent to the human |
|---|---|---|---|
| 1 | 9 | 4 (0.90) | 5 |
| 2 | 4 | 4 (0.90) | 0 |
| 3 | 6 | 5 (0.86) | 1 |
| 4 | 8 | 8 (0.87) | 0 |
| **All** | **27** | **21 (0.88)** | **6** |

The tree is empty; every open human question is answered. `/plan` can start.
