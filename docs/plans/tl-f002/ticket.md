# tl-f002: capture-lead builds the Resend client at import time

## Source
Harness v2 brief (fallback task), and the CI follow-up comment in `.github/workflows/ci.yml` ("Placeholder only, not a
secret. Follow-up: construct the client lazily, then drop this."), added in commit `2147880`.

> `frontend/app/api/capture-lead/route.ts` builds the Resend client at import time, so `next build` needs
> `RESEND_API_KEY`. Build it lazily, return a clear 503 `detail` if the key is missing at request time, add a test,
> and remove the CI placeholder key from `ci.yml`.

## Problem
`route.ts:5` runs `new Resend(process.env.RESEND_API_KEY ?? "")` when the module loads. The Resend SDK throws without a
key, so `next build` fails on any machine or CI job without the key. CI works around it with a fake key
(`ci.yml`, `RESEND_API_KEY: re_ci_build_placeholder`). Developers and forks hit the same failure.

## Acceptance criteria
- [ ] `next build` succeeds with no `RESEND_API_KEY` set.
- [ ] The Resend client is created only when a request needs to send an email.
- [ ] With the key missing at request time, the route behaves as decided in the grill (the brief says a clear 503 `detail`).
- [ ] A test covers the missing-key path and the normal path.
- [ ] The placeholder `RESEND_API_KEY` is removed from `.github/workflows/ci.yml` (and from the `ui-flows` job in `test.yml`), and CI stays green.

## Out of scope
- Changing the email content, Woodpecker, or the backend lead save.
