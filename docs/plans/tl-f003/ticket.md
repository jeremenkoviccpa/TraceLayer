# tl-f003: 2FA login hands out a full access token before the second factor

## Source
Raised at the tl-f001 plan checkpoint (`docs/plans/tl-f001-rate-limit-logging/plan.md` → "Plan checkpoint": "the 2FA
`totp_token` is a full access token (`auth.py:137`)"). Ticket text from the harness v2 brief:

> After the password step, `backend/api/v1/auth.py` (around line 137) issues `totp_token` with
> `create_access_token(..., expire_minutes=5)`, so it is a normal `type: access` JWT: for 5 minutes a user who never
> passed 2FA holds a token that works on the whole API. Change the architecture: issue a single-purpose `2fa_pending`
> token (own type, short expiry, only accepted by the 2FA verify endpoint at line ~431), reject it everywhere else in
> `get_current_user`, and update the frontend 2FA step to use it.

**Id note:** this is harness task `tl-f003`. It is **not** the security audit report's TL-F003 ("MFA not enforced for
non-admin standard user accounts", `docs/TraceLayer_Security_Audit_Report.md` §11.2).

## Problem
Anyone who knows a 2FA user's password gets, from `POST /v1/auth/login`, a JWT that `get_current_user` accepts on every
authenticated route for 5 minutes, without ever entering the second factor. 2FA is bypassed for that window. Nobody notices:
the frontend only ever sends this token to `/v1/auth/2fa/verify`, but an attacker doesn't have to.

## Acceptance criteria
- [ ] Login for a 2FA user returns a token whose `type` is `2fa_pending`, with a short expiry, and no access or refresh token.
- [ ] Any route protected by `get_current_user` (and so `get_current_admin`, `require_growth`, ...) rejects a `2fa_pending` token with 401.
- [ ] `POST /v1/auth/2fa/verify` accepts only a `2fa_pending` token: it rejects a normal access token and an expired pending token with 401.
- [ ] A valid pending token plus a valid TOTP or backup code still logs the user in, as today.
- [ ] The frontend 2FA step uses the pending token; login with and without 2FA works on desktop and mobile (automated Playwright flow).
- [ ] Backend tests: pending token rejected on normal routes, accepted only on verify, expired pending token rejected.
- [ ] ADR in `docs/decisions/` for the token-type design.

## Out of scope
- Enforcing MFA for all users (the audit report's TL-F003).
- Refresh-token rotation, logout-everywhere, or changing access-token lifetime.
- SSO, Google OAuth and partner-switch token flows, except that they must keep working.
