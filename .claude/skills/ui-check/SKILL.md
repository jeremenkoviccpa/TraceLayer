---
name: ui-check
description: Run TraceLayer and check a changed user flow automatically with Playwright on desktop and mobile - before and after screenshots, failing on console errors or broken steps. Use when a change is visible to users, or when asked to "test it on mobile".
---

# UI check

The goal is to look at the change the way a user would, on a laptop and on a phone. Use Playwright's device profiles, not hand-picked pixel sizes.

## 1. Run the app

```bash
cd backend && uvicorn main:app --port 8000            # needs Postgres + backend/.env
cd frontend && NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev -- -p 3000
```

If those ports are taken, pick others and set `NEXT_PUBLIC_API_URL` to match. Add the frontend origin to `CORS_ORIGINS` for that run.

**Agents:** `core/config.py` auto-loads `.env` from the working directory, and startup runs migrations and schedulers.
So an agent should never start the backend from `backend/` with your real `.env`. Run uvicorn from a scratch directory
with `--app-dir <repo>/backend` and `PYTHONPATH=<repo>/backend`, using `env -i` and explicit dummy values
(`APP_ENV=development`, `DATABASE_URL` pointing at a throwaway Postgres, a generated `FERNET_KEY`). Put an `alembic.ini` in
that scratch directory whose `script_location` is the absolute path to the migrations folder.
Use your own local test account. Never paste credentials into scripts or docs. Read them from env vars.

## 2. Write the flow, run it before and after

No manual checklists. The check is a script that drives the changed flow, screenshots every step on desktop
and mobile (Playwright device profiles), and **fails** on a console error, a page error, a 5xx, a broken step or sideways overflow on mobile.

Once: `cd .claude/skills/ui-check && npm ci && npx playwright install chromium`.

Write `docs/plans/<id>/ui-flow.mjs`:

```js
export const name = "login-2fa";
// optional: mock API routes so the flow is deterministic and needs no real account
export async function setup(context) {
  await context.route("**/v1/auth/login", (r) => r.fulfill({ json: { requires_2fa: true, pending_token: "x" } }));
}
export async function run(page, { step, expect }) {
  await page.goto("/login");                                  // ← the page you changed
  await step("login-form");
  await page.getByLabel("Email").fill("user@example.com");    // ← drive it into the changed state
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.getByText(/authentication code/i).waitFor();
  await step("2fa-form");
  expect(page.url().endsWith("/login"), "stays on /login until the code is verified");
}
```

Run it twice, into `docs/plans/<id>/screenshots/`:

```bash
# before: the base branch, in a worktree, on another port
git worktree add ../tl-base main && (cd ../tl-base/frontend && npm ci && npm run dev -- -p 3100)
APP_URL=http://localhost:3100 node .claude/skills/ui-check/run-flow.mjs docs/plans/<id>/ui-flow.mjs --out docs/plans/<id>/screenshots --label before
# after: this branch
APP_URL=http://localhost:3000 node .claude/skills/ui-check/run-flow.mjs docs/plans/<id>/ui-flow.mjs --out docs/plans/<id>/screenshots --label after
```

The **after** run must pass (exit 0). The **before** run is allowed to fail when the change is a fix; say so in the report.
Each run writes `<label>-<flow>-result.json` with the problems it found, and every screenshot name carries the flow name,
so several flows can share one folder. A task with more than one flow uses `ui-flow-<name>.mjs` for the extra ones.
Mocks prove the UI does the right thing with the API contract; backend tests prove the API keeps it. If the flow
needs the real backend, follow section 1 and read the test account from env vars.

## 3. Look at the screenshots and report

The script catches errors; you still look at each PNG: the change is visible, text is readable, buttons are big enough to tap.
Add to `test-report.md`: the flow file, the pass/fail line per device for before and after, and one line per screenshot.
If you couldn't run the app, say so and why. Don't skip it silently.

## In CI

`.github/workflows/test.yml` job **UI flows** builds the frontend, starts it, runs every `docs/plans/*/ui-flow*.mjs`
touched by the PR, and uploads the screenshots as an artifact.
