// tl-f003 UI flow: a 2FA partner signs in on /partner-login, gets the code step, verifies, and lands on
// /partner/clients signed in. API mocked (K16), same mocks as ui-flow.mjs with is_partner_account: true.
// Never reload after verify (Q3.5).
//
//   APP_URL=http://localhost:3000 node .claude/skills/ui-check/run-flow.mjs docs/plans/tl-f003/ui-flow-partner.mjs \
//     --out docs/plans/tl-f003/screenshots --label after

import { installMocks, settle, waitUntil, visible, emailInput, passwordInput, codeInput, USERS, PASSWORD, CODE } from "./ui-flow.mjs";

export const name = "partner-login-2fa";

let state;
export async function setup(context) {
  state = await installMocks(context, { isPartner: true });
}

const path = (page) => new URL(page.url()).pathname;

export async function run(page, { step, expect }) {
  const clientsHeading = page.getByRole("heading", { level: 1, name: /^clients$/i });

  await page.goto("/partner-login"); // the only page load in this flow
  await emailInput(page).fill(USERS.PARTNER.email);
  await passwordInput(page).fill(PASSWORD);
  await step("partner-login-form");
  await page.getByRole("button", { name: /sign in to partner portal/i }).click();

  const codeShown = await visible(codeInput(page));
  if (!codeShown) {
    await step("no-2fa-form");
    const shownError = await page.locator(".bg-red-50").first().textContent({ timeout: 1000 }).catch(() => null);
    expect(false, `the 2FA code form appears on /partner-login after a requires_2fa login (login calls: ${state.loginTokens.length}, error shown: ${JSON.stringify(shownError?.trim() ?? null)})`);
  }
  expect(await page.getByText(/two-factor authentication/i).first().isVisible(), "the 2FA form is labelled 'Two-factor authentication'");
  expect(path(page) === "/partner-login", `stays on /partner-login until the code is verified (got ${path(page)})`);
  const stored = await page.evaluate(() => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")]);
  expect(!stored[0] && !stored[1], "no tokens are stored after the password step");
  await codeInput(page).fill(CODE);
  await step("partner-2fa-form");

  // verify → /partner/clients. No reload from here on.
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
  const tokens = await page.evaluate(() => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")]);
  expect(tokens[0] === "access-2fa" && tokens[1] === "refresh-2fa", "the tokens from verify are stored");
  expect(
    !state.meAuth.some((h) => state.loginTokens.some((t) => h.includes(t))),
    "the pending token is never sent to /v1/auth/me",
  );

  expect(state.unmocked.length === 0, "unmocked: " + state.unmocked.join(", "));
}
