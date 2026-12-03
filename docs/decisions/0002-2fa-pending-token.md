# ADR-0002: A separate `2fa_pending` token type for the 2FA login step

- **Status:** accepted
- **Date:** 2026-12-03
- **Task:** `docs/plans/tl-f003/`

## Context
For a user with 2FA on, `POST /v1/auth/login` returned a `totp_token` made by `create_access_token`, so it was a normal
`type: "access"` JWT that lived 5 minutes. `get_current_user` didn't check `type`, so the password alone gave a token
every authenticated route accepted, including `POST /v1/auth/2fa/disable`, which turns 2FA off for good
(`docs/plans/tl-f003/grill.md` → Context). Every token `get_current_user` should accept already carries `type: "access"`
(grill Q1.1, K7), and our JWTs are decoded in only three places (Q1.2, K14).

## Decision
- The password step of a 2FA login returns a JWT with `type: "2fa_pending"` and only `sub`, `type`, `exp` and `iat`
  (no `company_id`, no `jti`), minted by `create_2fa_pending_token` in `core/security.py`. The response shape and the
  `totp_token` field name don't change (Q2.2, Q2.3).
- `get_current_user` is an allowlist: any token whose `type` isn't `"access"`, including a missing `type`, gets
  401 `Invalid token` before the user lookup (Q2.1, Q3.2). Admin, partner and plan-gated routes inherit it.
- `POST /v1/auth/2fa/verify` accepts only `type: "2fa_pending"` and answers 401 `Invalid or expired 2FA token` to
  anything else (Q3.3). It mints the real access token from the user row's `company_id`.
- The pending token is stateless and lives 5 minutes, set by `jwt_2fa_pending_expire_minutes` (Q1.3, Q1.4; K10, K11).
- No transition window: pending tokens issued before the deploy stop working at verify; the user re-enters the
  password (Q1.6, K12).

## Consequences
- A stolen or phished password no longer gives API access, and can't be used to turn 2FA off or reset its secret.
- New token types are safe by default: `get_current_user` rejects them until someone adds them on purpose.
- Any future issuer that forgets `type: "access"` gets 401 everywhere; `create_access_token` sets it, so use that.
- Deferred: a pending token can be reused until it expires, and the only brake on guessing codes is the
  10/minute per-IP limit on verify (which may be the proxy's IP). Single-use tokens, per-user attempt caps and TOTP
  replay protection are a follow-up ticket (Q1.3, K10).
- Rejected: a denylist of known-bad types in `get_current_user` (a new type would be accepted by default), and storing
  pending tokens server-side for now (needs a table and cleanup; revisit with the follow-up above).
- Revisit if we add another token type that must reach normal routes, or when the single-use follow-up lands.
