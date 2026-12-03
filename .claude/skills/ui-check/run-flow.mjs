// Automated UI check: runs one user flow on desktop and mobile, screenshots each step,
// and fails on console errors, page errors, failed requests to our API, or a broken step.
//
//   node .claude/skills/ui-check/run-flow.mjs <flow.mjs> [--out <dir>] [--label before|after]
//
// env: APP_URL (default http://localhost:3000)
//
// A flow file exports:
//   export const name = "login-2fa";
//   export async function setup(context) {}            // optional: mock routes, seed storage
//   export async function run(page, { step, expect }) { // drive the page
//     await page.goto("/login");
//     await step("login-form");                         // screenshot <out>/<label>-<flow>-<device>-01-login-form.png
//   }
// `expect(cond, message)` fails the flow with a clear message.
import { chromium, devices } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const flowPath = args.find((a) => !a.startsWith("--"));
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
if (!flowPath) {
  console.error("usage: run-flow.mjs <flow.mjs> [--out dir] [--label after]");
  process.exit(64);
}
const out = resolve(opt("--out", "."));
const label = opt("--label", "after");
const base = process.env.APP_URL ?? "http://localhost:3000";
const flow = await import(pathToFileURL(resolve(flowPath)).href);
// several flows can share one --out folder, so every file name carries the flow name
const flowName = flow.name ?? basename(flowPath, ".mjs");
mkdirSync(out, { recursive: true });

const DEVICES = [
  ["desktop", devices["Desktop Chrome"]],
  ["mobile", devices["iPhone 13"]],
];
// Noise we don't own: dev-server HMR chatter and browser extension messages.
const IGNORE = [/\[HMR\]/, /\[Fast Refresh\]/, /Download the React DevTools/];

const browser = await chromium.launch();
const results = [];
for (const [device, profile] of DEVICES) {
  const context = await browser.newContext({ ...profile, baseURL: base });
  if (flow.setup) await flow.setup(context, { device });
  const page = await context.newPage();
  const problems = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !IGNORE.some((r) => r.test(m.text()))) problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`);
  });
  let n = 0;
  const shots = [];
  const step = async (stepName) => {
    n += 1;
    const file = `${label}-${flowName}-${device}-${String(n).padStart(2, "0")}-${stepName}.png`;
    await page.screenshot({ path: join(out, file), fullPage: true });
    shots.push(file);
  };
  const expect = (cond, message) => {
    if (!cond) throw new Error(`expectation failed: ${message}`);
  };
  let error = null;
  try {
    await flow.run(page, { step, expect, device });
    // horizontal overflow is the usual mobile breakage
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) problems.push(`page is ${overflow}px wider than the viewport`);
  } catch (e) {
    error = e.message;
    await step("failure").catch(() => {});
  }
  const ok = !error && problems.length === 0;
  results.push({ device, ok, error, problems, screenshots: shots });
  console.log(`${ok ? "PASS" : "FAIL"} ${flowName} on ${device}${error ? ` - ${error}` : ""}`);
  for (const p of problems) console.log(`  - ${p}`);
  await context.close();
}
await browser.close();
writeFileSync(join(out, `${label}-${flowName}-result.json`), JSON.stringify({ flow: flowName, base, results }, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
