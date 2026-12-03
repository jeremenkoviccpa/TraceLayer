// tl-f003 UI flow for /partner-login, two scenarios in one page load (never reload after verify, Q3.5):
//   A. a 2FA user whose company is NOT a partner signs in, verifies, and is turned away: the partner-only error
//      is shown, the session is logged out through the provider (POST /v1/auth/logout, tokens cleared), and the
//      page stays on /partner-login (review round 1 nice-to-have).
//   B. a 2FA partner signs in on the same page, gets the code step, verifies, and lands on /partner/clients signed in.
// API mocked (K16): the mocks from ui-flow.mjs with is_partner_account: true for the partner, plus the overrides
// below for the non-partner 2FA user (they answer only that user's requests and fall back to ui-flow.mjs for the rest,
// so the catch-all is still registered first and still records anything unmocked).
//
//   APP_URL=http://localhost:3000 node .claude/skills/ui-check/run-flow.mjs docs/plans/tl-f003/ui-flow-partner.mjs \
//     --out docs/plans/tl-f003/screenshots --label after

import { installMocks, settle, waitUntil, visible, emailInput, passwordInput, codeInput, fakeJwt, USERS, PASSWORD, CODE } from "./ui-flow.mjs";

export const name = "partner-login-2fa";

const NON_PARTNER = USERS.TWOFA; // a 2FA user whose company has is_partner_account: false
const NP_ACCESS = "access-2fa-nonpartner";
const NP_REFRESH = "refresh-2fa-nonpartner";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

// Registered after installMocks, so Playwright tries these first; anything that isn't the non-partner
// user's request goes on to the ui-flow.mjs mocks with route.fallback().
async function installNonPartnerMocks(context, state) {
  const np = { loginTokens: [], verifyBodies: [], meAuth: [], companyCalls: 0, logoutBodies: [] };
  const answer = (route, status, json) => {
    state.lastApiActivity = Date.now();
    return route.fulfill({ status, headers: CORS, contentType: "application/json", body: JSON.stringify(json) });
  };
  const bearer = (req) => (req.headers()["authorization"] ?? "").replace(/^Bearer /, "");
  const on = (path, handler) =>
    context.route((url) => url.pathname === path, async (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") return route.fallback();
      return handler(route, req);
    });

  await on("/v1/auth/login", (route, req) => {
    const { email, password } = req.postDataJSON() ?? {};
    if (email !== NON_PARTNER.email || password !== PASSWORD) return route.fallback();
    const totp_token = fakeJwt({ sub: NON_PARTNER.id, type: "2fa_pending", n: `np-${np.loginTokens.length + 1}`, exp: 1893456000, iat: 1893455700 });
    np.loginTokens.push(totp_token);
    return answer(route, 200, { access_token: "", refresh_token: "", token_type: "bearer", requires_2fa: true, totp_token });
  });
  await on("/v1/auth/2fa/verify", (route, req) => {
    const body = req.postDataJSON() ?? {};
    if (!np.loginTokens.includes(body.totp_token)) return route.fallback();
    np.verifyBodies.push(body);
    if (body.totp_token !== np.loginTokens.at(-1) || body.code !== CODE) {
      return answer(route, 401, { detail: "Invalid or expired 2FA token" });
    }
    return answer(route, 200, { access_token: NP_ACCESS, refresh_token: NP_REFRESH, token_type: "bearer", requires_2fa: false, totp_token: null });
  });
  await on("/v1/auth/me", (route, req) => {
    if (bearer(req) !== NP_ACCESS) return route.fallback();
    np.meAuth.push(req.headers()["authorization"]);
    return answer(route, 200, { ...NON_PARTNER, full_name: null, role: "admin", email_verified: true, totp_enabled: true });
  });
  await on("/v1/org/company", (route, req) => {
    if (bearer(req) !== NP_ACCESS) return route.fallback();
    np.companyCalls += 1;
    return answer(route, 200, {
      id: NON_PARTNER.company_id, name: "Flow Test Co", plan: "free", created_at: "2026-12-01T10:00:00Z",
      onboarding_completed: true, is_partner_account: false, is_pentest_agency: false, primary_frameworks: ["soc2"],
    });
  });
  // record what logout sends, then let the ui-flow.mjs mock answer it (204)
  await on("/v1/auth/logout", (route, req) => {
    np.logoutBodies.push(req.postDataJSON() ?? {});
    return route.fallback();
  });
  return np;
}

let state;
let np;
export async function setup(context) {
  state = await installMocks(context, { isPartner: true }); // catch-all first, inside installMocks
  np = await installNonPartnerMocks(context, state);
}

const path = (page) => new URL(page.url()).pathname;
const storedTokens = (page) =>
  page.evaluate(() => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")]);

export async function run(page, { step, expect }) {
  const clientsHeading = page.getByRole("heading", { level: 1, name: /^clients$/i });
  const signIn = page.getByRole("button", { name: /sign in to partner portal/i });
  const notPartnerError = page.getByText(/this login is for partner accounts only/i);

  // the 2FA code step after a requires_2fa login; fails with what the page showed instead
  const expectCodeStep = async (calls) => {
    if (await visible(codeInput(page))) return;
    await step("no-2fa-form");
    const shownError = await page.locator(".bg-red-50").first().textContent({ timeout: 1000 }).catch(() => null);
    expect(false, `the 2FA code form appears on /partner-login after a requires_2fa login (login calls: ${calls}, error shown: ${JSON.stringify(shownError?.trim() ?? null)})`);
  };

  await page.goto("/partner-login"); // the only page load in this flow

  // ── A. non-partner 2FA user: verify succeeds, then the partner check turns them away ──
  await emailInput(page).fill(NON_PARTNER.email);
  await passwordInput(page).fill(PASSWORD);
  await step("nonpartner-login-form");
  await signIn.click();
  await expectCodeStep(np.loginTokens.length);
  expect(path(page) === "/partner-login", `stays on /partner-login until the code is verified (got ${path(page)})`);
  let stored = await storedTokens(page);
  expect(!stored[0] && !stored[1], "no tokens are stored after the non-partner's password step");
  await codeInput(page).fill(CODE);
  await step("nonpartner-2fa-form");
  await page.getByRole("button", { name: /^verify$/i }).click();
  expect(await waitUntil(page, () => np.verifyBodies.length > 0), "the verify endpoint is called for the non-partner");
  expect(np.verifyBodies.at(-1).totp_token === np.loginTokens.at(-1), "verify sends the non-partner's pending token from the login");
  const rejected = await visible(notPartnerError, 15000);
  await settle(page, state);
  await step("nonpartner-rejected");
  expect(rejected, "the partner-only error is shown to a non-partner after verify");
  expect(np.companyCalls > 0, "the partner check loads the company with the verified session");
  expect(path(page) === "/partner-login", `a non-partner stays on /partner-login (got ${path(page)})`);
  stored = await storedTokens(page);
  expect(!stored[0] && !stored[1], `the non-partner's tokens are cleared from localStorage (access: ${!!stored[0]}, refresh: ${!!stored[1]})`);
  expect(
    np.logoutBodies.length === 1 && np.logoutBodies[0].refresh_token === NP_REFRESH,
    `POST /v1/auth/logout is called once with the verified session's refresh token (calls: ${np.logoutBodies.length})`,
  );
  expect(await signIn.isVisible(), "the password form is shown again after the rejection");
  expect(!(await codeInput(page).first().isVisible()), "the code form is gone after the rejection");

  // ── B. 2FA partner on the same page: code step, verify, /partner/clients. No reload from here on. ──
  await emailInput(page).fill(USERS.PARTNER.email);
  await passwordInput(page).fill(PASSWORD);
  await step("partner-login-form");
  await signIn.click();
  await expectCodeStep(state.loginTokens.length);
  expect(await page.getByText(/two-factor authentication/i).first().isVisible(), "the 2FA form is labelled 'Two-factor authentication'");
  expect(path(page) === "/partner-login", `stays on /partner-login until the code is verified (got ${path(page)})`);
  stored = await storedTokens(page);
  expect(!stored[0] && !stored[1], "no tokens are stored after the password step");
  expect((await codeInput(page).first().inputValue()) === "", "the code field is empty for the partner's code step");
  await codeInput(page).fill(CODE);
  await step("partner-2fa-form");

  await page.getByRole("button", { name: /^verify$/i }).click();
  expect(await waitUntil(page, () => state.verifyBodies.length > 0), "the verify endpoint is called");
  expect(state.verifyBodies.at(-1).totp_token === state.loginTokens.at(-1), "verify sends the pending token from the login");
  const landed = await visible(clientsHeading, 15000); // the (partner) layout renders children only with a partner user
  await settle(page, state);
  await step("partner-after-verify");
  expect(
    path(page) === "/partner/clients",
    `still on /partner/clients after the verify mock was called (verify calls: ${state.verifyBodies.length}, now on ${path(page)})`,
  );
  expect(landed, "the partner clients page renders after verify");
  expect(await visible(page.getByText(USERS.PARTNER.email), 2000), "the partner layout shows the signed-in partner");
  const tokens = await storedTokens(page);
  expect(tokens[0] === "access-2fa" && tokens[1] === "refresh-2fa", "the tokens from verify are stored");
  expect(np.logoutBodies.length === 1, `the partner's sign-in does not log out again (logout calls: ${np.logoutBodies.length})`);

  const pending = [...state.loginTokens, ...np.loginTokens];
  expect(
    ![...state.meAuth, ...np.meAuth].some((h) => pending.some((t) => h.includes(t))),
    "a pending token is never sent to /v1/auth/me",
  );
  expect(state.unmocked.length === 0, "unmocked: " + state.unmocked.join(", "));
}
