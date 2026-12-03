// tl-f003 UI flow: /login with and without 2FA, the Back button, and landing on /dashboard after verify.
// The API is mocked (CI runs the frontend without a backend, K16). Never reload after verify (Q3.5):
// the bug this guards is client state (AuthProvider.user) that a reload would hide.
//
//   APP_URL=http://localhost:3000 node .claude/skills/ui-check/run-flow.mjs docs/plans/tl-f003/ui-flow.mjs \
//     --out docs/plans/tl-f003/screenshots --label after
//
// installMocks/settle/fakeJwt are also used by ui-flow-partner.mjs.

export const name = "login-2fa";

const PLAIN = { id: "u-plain", email: "plain@example.com", company_id: "c-plain" };
const TWOFA = { id: "u-2fa", email: "twofa@example.com", company_id: "c-2fa" };
const PARTNER = { id: "u-partner", email: "partner@example.com", company_id: "c-partner" };
export const USERS = { PLAIN, TWOFA, PARTNER };
export const PASSWORD = "not-a-real-password-1";
export const CODE = "123456";

// A string shaped like a JWT (header.payload.signature). The signature is fake; the frontend never decodes it.
export function fakeJwt(claims) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.ui-flow-fake-signature`;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

const NOW = "2026-12-01T10:00:00Z";

function company(user, isPartner) {
  return {
    id: user.company_id,
    name: isPartner ? "Flow Partner Agency" : "Flow Test Co",
    plan: "free",
    created_at: NOW,
    onboarding_completed: true,
    is_partner_account: isPartner,
    is_pentest_agency: false,
    primary_frameworks: ["soc2"],
  };
}

// Registers the catch-all FIRST, then the specific mocks (Playwright tries the most recently registered
// route first, so the specific ones win). Returns `state` for the flow to assert on.
export async function installMocks(context, { isPartner }) {
  const state = {
    unmocked: [],
    calls: {}, // path -> count
    loginTokens: [], // pending tokens handed out, in order
    verifyBodies: [],
    meAuth: [], // Authorization headers seen on GET /v1/auth/me
    lastApiActivity: Date.now(),
    inflight: 0,
  };
  const twofaUser = isPartner ? PARTNER : TWOFA;
  // A returning user: has seen the first-run product tour and accepted the cookie banner
  // (the tour overlay and the banner would otherwise cover the sidebar's Sign out button).
  await context.addInitScript(() => {
    localStorage.setItem("tl_tour_done", "1");
    localStorage.setItem("tl_cookie_consent", "accepted");
  });
  const accessFor = new Map([
    ["access-plain", PLAIN],
    ["access-2fa", twofaUser],
  ]);

  // Wraps a handler: answers CORS preflight, counts the call, adds CORS headers.
  const mock = (path, handler) => async (route) => {
    const req = route.request();
    state.lastApiActivity = Date.now();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    state.calls[path] = (state.calls[path] ?? 0) + 1;
    state.inflight += 1;
    try {
      const { status = 200, json } = await handler(req);
      if (status === 204) return await route.fulfill({ status, headers: CORS });
      return await route.fulfill({ status, headers: CORS, contentType: "application/json", body: JSON.stringify(json) });
    } finally {
      state.inflight -= 1;
      state.lastApiActivity = Date.now();
    }
  };
  const on = (path, handler) =>
    context.route((url) => url.pathname === path, mock(path, handler));

  // 1. catch-all: anything under /v1 that no specific mock answers is a broken flow.
  await context.route("**/v1/**", async (route) => {
    const req = route.request();
    state.lastApiActivity = Date.now();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    state.unmocked.push(`${req.method()} ${req.url()}`);
    return route.fulfill({ status: 599, headers: CORS, contentType: "application/json", body: '{"detail":"unmocked in ui-flow"}' });
  });

  // Vercel Analytics / Speed Insights load /_vercel/*/script.js in a production build; only Vercel serves them.
  await context.route("**/_vercel/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));

  // 2. auth
  await on("/v1/auth/sso/check", () => ({ json: { sso_enabled: false } }));
  await on("/v1/auth/login", (req) => {
    const { email, password } = req.postDataJSON() ?? {};
    if (password !== PASSWORD) return { status: 401, json: { detail: "Invalid email or password" } };
    if (email === PLAIN.email) {
      return { json: { access_token: "access-plain", refresh_token: "refresh-plain", token_type: "bearer", requires_2fa: false, totp_token: null } };
    }
    if (email === twofaUser.email) {
      const n = state.loginTokens.length + 1;
      const totp_token = fakeJwt({ sub: twofaUser.id, type: "2fa_pending", n, exp: 1893456000, iat: 1893455700 });
      state.loginTokens.push(totp_token);
      return { json: { access_token: "", refresh_token: "", token_type: "bearer", requires_2fa: true, totp_token } };
    }
    return { status: 401, json: { detail: "Invalid email or password" } };
  });
  await on("/v1/auth/2fa/verify", (req) => {
    const body = req.postDataJSON() ?? {};
    state.verifyBodies.push(body);
    const latest = state.loginTokens[state.loginTokens.length - 1];
    if (body.totp_token !== latest || body.code !== CODE) {
      return { status: 401, json: { detail: "Invalid or expired 2FA token" } };
    }
    return { json: { access_token: "access-2fa", refresh_token: "refresh-2fa", token_type: "bearer", requires_2fa: false, totp_token: null } };
  });
  await on("/v1/auth/me", (req) => {
    const auth = req.headers()["authorization"] ?? "";
    state.meAuth.push(auth);
    const user = accessFor.get(auth.replace(/^Bearer /, ""));
    if (!user) return { status: 401, json: { detail: "Invalid token" } };
    return { json: { ...user, full_name: null, role: "admin", email_verified: true, totp_enabled: user !== PLAIN } };
  });
  await on("/v1/auth/refresh", () => ({ status: 401, json: { detail: "Invalid refresh token" } }));
  await on("/v1/auth/logout", () => ({ status: 204 }));

  // 3. what the landing pages load
  await on("/v1/org/company", (req) => {
    const auth = (req.headers()["authorization"] ?? "").replace(/^Bearer /, "");
    const user = accessFor.get(auth);
    if (!user) return { status: 401, json: { detail: "Invalid token" } };
    return { json: company(user, user === PARTNER) };
  });
  await on("/v1/billing/subscription", () => ({ json: { plan: "free", subscription_status: null, ls_subscription_id: null } }));
  // /dashboard
  await on("/v1/org/onboarding-status", () => ({
    json: { has_integration: true, has_evidence: true, has_vendor: true, has_member: true, has_training: true, has_report: true, has_risk: true },
  }));
  await on("/v1/compliance/drift-events", () => ({ json: [] }));
  await on("/v1/custom-frameworks", () => ({ json: [] }));
  await on("/v1/integrations", () => ({ json: [] }));
  await on("/v1/evidence", () => ({ json: { items: [], total: 0, page: 1, page_size: 1, pages: 0 } }));
  await on("/v1/compliance/score", (req) => ({
    json: { framework: new URL(req.url()).searchParams.get("framework") ?? "soc2", overall_score: 72, evaluated_at: NOW, controls: [] },
  }));
  await on("/v1/compliance/score-history", () => ({ json: [{ score: 70, ts: "2026-11-30T10:00:00Z" }, { score: 72, ts: NOW }] }));
  await on("/v1/compliance/evidence-activity", () => ({ json: [{ day: "2026-12-01", count: 0 }] }));
  await on("/v1/reports", () => ({ json: { items: [], total: 0, page: 1, page_size: 20, pages: 0 } }));
  await on("/v1/compliance/readiness", (req) => ({
    json: {
      framework: new URL(req.url()).searchParams.get("framework") ?? "soc2",
      readiness_score: 72, automated_score: 80, manual_score: 50, weeks_estimate: 4, stage: "building",
      manual_total: 10, manual_compliant: 5, controls_passing: 8, controls_failing: 2, controls_no_evidence: 1, controls_total: 11,
    },
  }));
  await on("/v1/audit-log", () => ({ json: { items: [], total: 0, page: 1, page_size: 6, pages: 0 } }));
  // /partner/clients
  await on("/v1/partner/clients", () => ({ json: [] }));

  return state;
}

// Waits until no mocked /v1 request has been seen for `quietMs` (the layout's getCompany effects have resolved).
export async function settle(page, state, quietMs = 1500, maxMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (state.inflight === 0 && Date.now() - state.lastApiActivity >= quietMs) return;
    await page.waitForTimeout(100);
  }
}

export async function waitUntil(page, cond, maxMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (cond()) return true;
    await page.waitForTimeout(100);
  }
  return cond();
}

export const visible = (locator, timeout = 10000) =>
  locator.first().waitFor({ state: "visible", timeout }).then(() => true, () => false);

// Labels on the auth pages aren't tied to inputs on main, so each locator falls back to the input itself.
export const emailInput = (page) => page.getByLabel(/^email$/i).or(page.locator('input[type="email"]'));
export const passwordInput = (page) => page.getByLabel(/^password$/i).or(page.locator('input[type="password"]'));
export const codeInput = (page) => page.getByLabel(/authentication code/i).or(page.getByPlaceholder("000000"));

let state;
export async function setup(context) {
  state = await installMocks(context, { isPartner: false });
}

const path = (page) => new URL(page.url()).pathname;

// Client-side sign out from the dashboard sidebar (no page load). On mobile the sidebar opens from the menu button.
async function signOut(page, device) {
  if (device === "mobile") await page.locator("button:has(svg.lucide-menu)").first().click();
  await page.getByRole("button", { name: /^sign out$/i }).first().click();
  await page.waitForURL("**/login");
}

export async function run(page, { step, expect, device }) {
  const signIn = page.getByRole("button", { name: /^sign in$/i });
  const twoFaHeading = page.getByText(/two-factor authentication/i);
  const dashboardHeading = page.getByRole("heading", { level: 1, name: /^dashboard$/i });

  const passwordStep = async (email) => {
    await emailInput(page).fill(email);
    await passwordInput(page).fill(PASSWORD);
    await signIn.click();
  };

  // ── A. login without 2FA ────────────────────────────────────────────────
  await page.goto("/login"); // the only page load in this flow
  await emailInput(page).fill(PLAIN.email);
  await passwordInput(page).fill(PASSWORD);
  await step("login-form");
  await signIn.click();
  expect(await visible(dashboardHeading, 15000), "a user without 2FA reaches the dashboard after sign in");
  await settle(page, state);
  expect(path(page) === "/dashboard", `a user without 2FA stays on /dashboard (got ${path(page)})`);
  expect(await visible(page.getByText(PLAIN.email), 2000), "the dashboard shows the signed-in non-2FA user");
  await step("no-2fa-dashboard");
  await signOut(page, device);
  // a new session in this tab: let the dashboard layout run its onboarding/getCompany check again
  await page.evaluate(() => sessionStorage.clear());

  // ── B. 2FA user: password step shows the code form, still on /login ────
  await passwordStep(TWOFA.email);
  expect(await visible(codeInput(page)), "the 2FA code form appears after a requires_2fa login");
  expect(await twoFaHeading.first().isVisible(), "the 2FA form is labelled 'Two-factor authentication'");
  expect(path(page) === "/login", `stays on /login until the code is verified (got ${path(page)})`);
  const stored = await page.evaluate(() => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")]);
  expect(!stored[0] && !stored[1], "no tokens are stored after the password step");
  await step("2fa-form");

  // ── C. verify → /dashboard, signed in, no bounce to /login. No reload from here on. ──
  await codeInput(page).fill(CODE);
  await page.getByRole("button", { name: /^verify$/i }).click();
  expect(await waitUntil(page, () => state.verifyBodies.length > 0), "the verify endpoint is called");
  expect(state.verifyBodies.at(-1).totp_token === state.loginTokens.at(-1), "verify sends the pending token from the login");
  const landed = await visible(dashboardHeading, 15000); // the (dashboard) layout renders children only with a user
  await settle(page, state);
  await step("after-verify");
  expect(
    path(page) === "/dashboard",
    `still on /dashboard after the verify mock was called (verify calls: ${state.verifyBodies.length}, now on ${path(page)})`,
  );
  expect(landed, "the dashboard renders for the 2FA user after verify");
  expect(await visible(page.getByText(TWOFA.email), 2000), "the dashboard shows the signed-in 2FA user");
  const tokens = await page.evaluate(() => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")]);
  expect(tokens[0] === "access-2fa" && tokens[1] === "refresh-2fa", "the tokens from verify are stored");

  // ── D. Back: returns to the password form; signing in again gives a fresh, empty code step ──
  await signOut(page, device);
  await page.evaluate(() => sessionStorage.clear());
  await passwordStep(TWOFA.email);
  expect(await visible(codeInput(page)), "the 2FA code form appears for the second 2FA login");
  await codeInput(page).fill("999999");
  const loginsBeforeBack = state.loginTokens.length;
  await page.getByRole("button", { name: /back to login/i }).click();
  expect(await visible(signIn, 5000), "Back shows the password form again");
  await page.waitForTimeout(500);
  expect(state.loginTokens.length === loginsBeforeBack, "Back does not submit the password form again");
  expect(!(await codeInput(page).first().isVisible()), "Back hides the code form");
  await step("back-to-password");
  await passwordStep(TWOFA.email);
  expect(await visible(codeInput(page)), "the 2FA code form appears again after Back and sign in");
  expect((await codeInput(page).first().inputValue()) === "", "the code field is empty after Back");
  await codeInput(page).fill(CODE);
  await step("2fa-code-entered");
  await page.getByRole("button", { name: /^verify$/i }).click();
  expect(await visible(dashboardHeading, 15000), "the dashboard renders after the second verify");
  await settle(page, state);
  expect(path(page) === "/dashboard", `still on /dashboard after the second verify (got ${path(page)})`);
  expect(state.verifyBodies.at(-1).totp_token === state.loginTokens.at(-1), "the second verify sends the newest pending token");
  await step("dashboard-after-back");

  expect(
    !state.meAuth.some((h) => state.loginTokens.some((t) => h.includes(t))),
    "the pending token is never sent to /v1/auth/me",
  );
  expect(state.unmocked.length === 0, "unmocked: " + state.unmocked.join(", "));
}
