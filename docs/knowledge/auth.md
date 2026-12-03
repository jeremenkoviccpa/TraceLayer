# Auth

As of 2026-12-03. Sources are line numbers on `chore/ai-harness-v2`.

## Tokens
- **Access token:** HS256 JWT signed with `settings.secret_key`, claims `sub` (user id), `company_id`, `exp`, `type: "access"`.
  Default life 30 minutes. `backend/core/security.py:21-38`, `backend/core/config.py:8`
- **Refresh token:** random 64-byte url-safe string; only its SHA-256 is stored (`RefreshToken.token_hash`), 7 days.
  `backend/core/security.py:45-49`, `backend/core/config.py:9`
- **`get_current_user`** decodes the bearer token, loads the user by `sub` and returns 401 `Invalid token` / `User not found`.
  It does **not** check the `type` claim. `backend/core/deps.py:17-43`
- The rate limiter only trusts tokens with `type == "access"` when it logs who hit a limit (TL-F001). `backend/core/limiter.py:46`

## Login and 2FA
- `POST /v1/auth/login`: wrong email or password → 401 `Invalid credentials` (same text for both). `backend/api/v1/auth.py:127-133`
- If `user.totp_enabled`, login returns `requires_2fa: true` and a `totp_token` instead of real tokens.
  That `totp_token` is a normal access token with a 5-minute expiry (`auth.py:136-143`). Harness task `tl-f003`, raised at the
  tl-f001 plan checkpoint. Not the audit report's TL-F003, which is "MFA not enforced for non-admin users" (report §11.2).
- `POST /v1/auth/2fa/verify` takes `totp_token` + `code`, accepts a TOTP code (`valid_window=1`) or consumes a backup code,
  then issues access + refresh tokens. `backend/api/v1/auth.py:423-472`
- Frontend: `lib/api.ts:98-117` (`login`, `verify2FA`), `app/(auth)/login/page.tsx` shows the code step.
- TOTP secrets and backup codes are Fernet-encrypted at rest (`totp_secret_enc`, `totp_backup_codes_enc`). `auth.py:370-371`

## Other ways in
- Google OAuth: `api/v1/auth_google.py:122`. SSO (SAML/OIDC): `api/v1/auth_sso.py:196`, `services/sso_service.py`.
  Org invite acceptance: `api/v1/org.py:238`. All mint a normal access token.
- **Partner context switch:** a partner user gets a 60-minute access token whose `company_id` is the client company and
  `partner_id` is their own (`api/v1/partner.py:226-231`). `get_current_user` swaps `user.company_id` for that request
  without saving it (`core/deps.py:36-41`).

## Roles
- `get_current_admin` → 403 unless `role == "admin"`. `get_current_partner` → 403 unless the company is a partner account. `core/deps.py:46-62`
