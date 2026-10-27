// Visual + behavioural audit of every App Router route, per role, at several viewport widths.
//
//   node e2e/visual-audit.mjs [--widths=360,1440] [--only=elder,caregiver] [--routes=/elder,/login]
//
// Requires: backend on :4000 (TELEMETRY_MODE=mock, NOTIFICATION_SMS_PROVIDER=mock, a DEV database
// seeded with the demo household) and the frontend on :3000. Credentials are read from the
// git-ignored local-only/demo-seed.env and never printed. Screenshots and the JSON report go to
// local-only/qa/ (git-ignored).
import { chromium } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const outDir = path.join(root, "local-only", "qa");
fs.mkdirSync(outDir, { recursive: true });

const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.API_URL ?? "http://localhost:4000/api/v1";
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const WIDTHS = (arg("widths") ?? "360,1440").split(",").map(Number);
const ONLY = arg("only")?.split(",");
const ROUTE_FILTER = arg("routes")?.split(",");

function readSecrets() {
  const file = path.join(root, "local-only", "demo-seed.env");
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}
const secrets = readSecrets();
const ACCOUNTS = {
  elder: { email: "devendra@gca.test", password: secrets.DEMO_PASSWORD_ELDER },
  caregiver: { email: "kavita@gca.test", password: secrets.DEMO_PASSWORD_CAREGIVER },
  contact: { email: "aarav@gca.test", password: secrets.DEMO_PASSWORD_TRUSTED_CONTACT },
  admin: { email: "lakshay@gca.test", password: secrets.DEMO_PASSWORD_ADMIN },
};

async function api(token, method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return json.data;
}

async function apiLogin(role) {
  const d = await api(null, "POST", "/auth/login", { email: ACCOUNTS[role].email, password: ACCOUNTS[role].password });
  if (!d?.accessToken) throw new Error(`API login failed for ${role}`);
  return d.accessToken;
}

/** Resolve ids for dynamic routes; makes sure an open emergency exists (simulated, mock SMS). */
async function resolveIds() {
  const cg = await apiLogin("caregiver");
  const elders = await api(cg, "GET", "/elders");
  const elderId = elders[0].id;
  const devices = await api(cg, "GET", "/devices");
  const deviceId = devices[0]?.id;
  let alerts = await api(cg, "GET", "/alerts?open=true&severity=EMERGENCY&limit=1");
  if (!alerts?.length && deviceId) {
    await api(cg, "POST", `/devices/${deviceId}/simulate`, { heartRate: 88, spo2: 96, fallStatus: true, wifiRssi: -60 });
    await new Promise((r) => setTimeout(r, 500));
    alerts = await api(cg, "GET", "/alerts?open=true&severity=EMERGENCY&limit=1");
  }
  const meds = await api(cg, "GET", `/elders/${elderId}/medications`);
  return { elderId, deviceId, alertId: alerts?.[0]?.id, medicationId: meds?.[0]?.id };
}

function routesFor(role, ids) {
  const e = ids.elderId;
  return {
    public: ["/login", "/register", "/forgot-password", "/reset-password", "/does-not-exist"],
    elder: ["/elder", "/elder/health", "/elder/medications", "/elder/emergency", "/elder/voice", "/elder/notifications", "/elder/profile"],
    caregiver: [
      "/caregiver",
      "/caregiver/alerts",
      ids.alertId && `/caregiver/alerts/${ids.alertId}`,
      "/caregiver/elders",
      `/caregiver/elders/${e}`,
      `/caregiver/elders/${e}/monitoring`,
      `/caregiver/elders/${e}/medications`,
      ids.medicationId && `/caregiver/elders/${e}/medications/${ids.medicationId}`,
      `/caregiver/elders/${e}/profile`,
      "/caregiver/devices",
      ids.deviceId && `/caregiver/devices/${ids.deviceId}`,
      "/caregiver/reports",
      "/caregiver/notifications",
      "/caregiver/profile",
    ],
    contact: ["/contact", ids.alertId && `/contact/alerts/${ids.alertId}`, "/contact/reports", "/contact/notifications", "/contact/profile"],
    admin: ["/admin", "/admin/users", "/admin/relationships", "/admin/devices", "/admin/configuration", "/admin/audit-logs", "/admin/notifications", "/admin/profile"],
  }[role].filter(Boolean);
}

async function uiLogin(page, role) {
  await page.goto(`${APP}/login`);
  await page.getByLabel(/email/i).fill(ACCOUNTS[role].email);
  await page.getByLabel(/password/i).first().fill(ACCOUNTS[role].password);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await page.waitForURL(new RegExp(`/${role === "contact" ? "contact" : role}(\\b|/|$)`), { timeout: 20000 });
}

const report = [];
const ids = await resolveIds();
const browser = await chromium.launch();
const roles = ["public", "elder", "caregiver", "contact", "admin"].filter((r) => !ONLY || ONLY.includes(r));

for (const role of roles) {
  for (const width of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: width < 800 ? 820 : 900 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const issues = [];
    page.on("console", (m) => m.type() === "error" && !/Failed to fetch RSC payload/.test(m.text()) && issues.push(`console: ${m.text().slice(0, 200)}`));
    page.on("pageerror", (e) => issues.push(`pageerror: ${e.message.slice(0, 200)}`));
    page.on("response", (r) => r.status() >= 500 && issues.push(`HTTP ${r.status()} ${r.url().replace(/\?.*/, "")}`));
    if (role !== "public") await uiLogin(page, role);

    for (const route of routesFor(role, ids)) {
      if (ROUTE_FILTER && !ROUTE_FILTER.some((f) => route.startsWith(f))) continue;
      const before = issues.length;
      await page.goto(`${APP}${route}`, { waitUntil: "networkidle" }).catch((e) => issues.push(`nav: ${e.message.slice(0, 120)}`));
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const unnamed = await page.evaluate(
        () =>
          [...document.querySelectorAll("button, a[href], input, select, textarea")].filter((el) => {
            const name = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "").trim();
            const labelled = el.id && document.querySelector(`label[for="${el.id}"]`);
            return !name && !labelled && !el.closest("label") && !el.getAttribute("aria-labelledby") && el.type !== "hidden";
          }).map((el) => el.outerHTML.slice(0, 120)),
      );
      const file = `${role}${route.replace(/[/[\]]/g, "_").replace(/_[0-9a-f-]{36}/g, "_id")}_${width}.png`;
      await page.screenshot({ path: path.join(outDir, file), fullPage: true });
      report.push({ role, width, route: route.replace(/[0-9a-f-]{36}/g, ":id"), overflow, unnamed: unnamed.length, unnamedSamples: unnamed.slice(0, 3), issues: issues.slice(before), file });
    }
    await context.close();
  }
}
await browser.close();
fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
const bad = report.filter((r) => r.overflow > 0 || r.issues.length || r.unnamed);
console.log(`audited ${report.length} route/width combinations; ${bad.length} with findings`);
for (const r of bad) console.log(`- [${r.role} ${r.width}] ${r.route} overflow=${r.overflow} unnamed=${r.unnamed} ${r.unnamedSamples.join(" ; ")} ${r.issues.join(" | ")}`);
