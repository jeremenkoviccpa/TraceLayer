# tl-f002 grill

## Context

- **Requirement:** CI follow-up comment "construct the client lazily, then drop this" (`.github/workflows/ci.yml:26-28`, commit `2147880` per `ticket.md` → Source). The harness v2 brief asks for lazy construction, a clear 503 `detail` when the key is missing, a test, and removal of the CI placeholder (`docs/plans/tl-f002/ticket.md` → Source, Acceptance criteria).
- **Root cause:** `new Resend(process.env.RESEND_API_KEY ?? "")` runs at module load (`frontend/app/api/capture-lead/route.ts:5`). Per the ticket, the SDK throws without a key, so `next build` fails (`ticket.md` → Problem).
- **Current user flow:**
  1. The user enters an email in the tool email gate (`frontend/components/tool-email-gate.tsx:31-35`) or the landing-page newsletter form (`frontend/app/page.tsx:914-918`) and submits.
  2. The client POSTs `{email, tool}` to `/api/capture-lead` and **ignores the response**: the gate calls `onUnlocked()` on success and on network error (`tool-email-gate.tsx:36-39`), and the newsletter form sets `newsletterSent` either way (`page.tsx:919-922`).
  3. The route validates the email (400 on invalid input, `route.ts:97-99`), saves the lead to the backend (`route.ts:104-121`, errors only logged), adds the lead to Woodpecker if its key is set (`route.ts:124-133`), then sends the Resend email only if `RESEND_API_KEY` is set (`route.ts:136-143`). Today a missing key silently skips the email.
  4. It returns `{ok: true}`. Any thrown error is caught and also returns `{ok: true}` ("Never block the user", `route.ts:145-149`).
- **Components and files touched:**
  - Route: `frontend/app/api/capture-lead/route.ts`.
  - CI: `.github/workflows/ci.yml:26-28` (frontend build env) and `.github/workflows/test.yml:115-117` (`ui-flows` job, "Build and start the frontend" env).
  - Tests: the frontend has no test runner, only `dev`, `build` and `start` scripts, and no jest/vitest devDependency (`frontend/package.json:5-9,27-35`). The repo's test tooling is backend pytest plus frontend `tsc`/`build` (`AGENTS.md:22,41-46,66`). Playwright exists only under `.claude/skills/ui-check` (`test.yml:110,129`).
  - Backend and migrations: none. The backend lead save is out of scope (`ticket.md` → Out of scope).
- **Related decisions:**
  - K9: UI changes are checked with a Playwright `ui-flow.mjs` (`docs/knowledge/decisions.md:17`). This ticket has no visible UI change.
  - K6: emails never go in logs (`docs/knowledge/decisions.md:14`). Relevant to any new missing-key log line.
  - `AGENTS.md:68`: new behaviour needs a test.
  - ADR-0001 (`docs/decisions/0001-ai-harness.md`) covers process only. No ADR covers this route.

## Parked: round 1 (asked, not answered yet)
tl-f002 was the fallback task; the demo moved, so tl-f003 runs instead. When this resumes, send these to the answerer.

| # | Node | Question | Recommended | Kind |
|---|---|---|---|---|
| Q1.1 | D1 | Key missing: 503 `{detail: "Email service not configured"}`, or keep 200 `{ok:true}` and log a warning? | 503; callers ignore the status (`tool-email-gate.tsx:31-39`, `page.tsx:914-922`), and the catch-all must not swallow it | decision |
| Q1.2 | D2 | Check the key after the backend save and Woodpecker, so a 503 never loses a lead? | yes | decision |
| Q1.3 | D3 | No frontend test runner: `node --test` + tsx, vitest, or a keyless build-and-curl smoke step in CI? | `node --test` with resend mocked; check the Node version (CI uses 20) | decision |
| Q1.4 | D4 | Is the placeholder only at `ci.yml:28` and `test.yml:117`, and does the `ci.yml` build prove its removal? | yes | fact |
| Q1.5 | D5 | Per-request client or a cached `getResend()` that returns null without a key? | cached `getResend()` | decision |
| Q1.6 | D1/K6 | Log the missing-key path without the email address? | yes, per K6 | fact |
