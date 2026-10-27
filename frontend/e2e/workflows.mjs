// Browser workflow checks through the real UI (Playwright). Same prerequisites as visual-audit.mjs:
// backend :4000 with TELEMETRY_MODE=mock + NOTIFICATION_SMS_PROVIDER=mock on a DEV database, frontend :3000.
// Uses only simulated telemetry; SMS is simulated. Exits non-zero on the first failed check.
import { chromium, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.API_URL ?? "http://localhost:4000/api/v1";
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, "local-only", "demo-seed.env"), "utf8")
    .split(/\r?\n/)
    .map((l) => /^([A-Z_]+)="?(.*?)"?$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const ACC = {
  elder: ["devendra@gca.test", env.DEMO_PASSWORD_ELDER],
  caregiver: ["kavita@gca.test", env.DEMO_PASSWORD_CAREGIVER],
  contact: ["aarav@gca.test", env.DEMO_PASSWORD_TRUSTED_CONTACT],
  admin: ["lakshay@gca.test", env.DEMO_PASSWORD_ADMIN],
};

async function api(token, method, p, body) {
  const r = await fetch(`${API}${p}`, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return (await r.json().catch(() => ({}))).data;
}
const token = async (role) => (await api(null, "POST", "/auth/login", { email: ACC[role][0], password: ACC[role][1] })).accessToken;

const results = [];
let lastPage = null;
async function step(name, fn) {
  try {
    if ((await fn()) !== "skip") results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split("\n").slice(0, 4).join(" ")}`);
    if (lastPage) await lastPage.screenshot({ path: path.join(root, "local-only", "qa", "workflow-failure.png"), fullPage: true }).catch(() => {});
    console.log(results.join("\n"));
    process.exit(1);
  }
}

const browser = await chromium.launch();
async function session(role, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 860 } });
  const page = await ctx.newPage();
  lastPage = page;
  if (role) {
    await page.goto(`${APP}/login`);
    await page.getByLabel(/email/i).fill(ACC[role][0]);
    await page.getByLabel(/password/i).first().fill(ACC[role][1]);
    await page.getByRole("button", { name: /log in/i }).click();
    await page.waitForURL(new RegExp(`/${role}`), { timeout: 20000 });
  }
  return { ctx, page };
}

// Close any open emergency so each run starts from a known state, then raise a fresh simulated fall.
const cg = await token("caregiver");
for (const a of (await api(cg, "GET", "/alerts?open=true&limit=50")) ?? []) await api(cg, "POST", `/alerts/${a.id}/resolve`, { resolutionNote: "QA reset" });
const device = (await api(cg, "GET", "/devices"))[0];

await step("wrong password shows an error and stays on login", async () => {
  const { page, ctx } = await session(null);
  await page.goto(`${APP}/login`);
  await page.getByLabel(/email/i).fill(ACC.elder[0]);
  await page.getByLabel(/password/i).first().fill("definitely-wrong-password");
  await page.getByRole("button", { name: /log in/i }).click();
  await expect(page.getByText(/invalid email or password/i)).toBeVisible();
  await ctx.close();
});

await step("role routing: elder cannot open the admin console", async () => {
  const { page, ctx } = await session("elder");
  await page.goto(`${APP}/admin`);
  await page.waitForURL(/\/elder/);
  await ctx.close();
});

await step("caregiver acknowledges a simulated fall from the overview queue", async () => {
  await api(cg, "POST", `/devices/${device.id}/simulate`, { heartRate: 90, spo2: 96, fallStatus: true });
  const { page, ctx } = await session("caregiver", 1440);
  await page.goto(`${APP}/caregiver`);
  const row = page.getByRole("listitem").filter({ hasText: "Possible fall" }).first();
  await expect(row).toBeVisible();
  await expect(row).toContainText(/to acknowledge|has not acknowledged/);
  await row.getByRole("button", { name: /acknowledge/i }).click();
  await expect(page.getByText(/Acknowledged by the caregiver/i).first()).toBeVisible({ timeout: 10000 });
  await ctx.close();
});

const alertId = (await api(cg, "GET", "/alerts?open=true&severity=EMERGENCY&limit=1"))[0].id;
await api(cg, "POST", `/emergencies/${(await api(cg, "GET", `/alerts/${alertId}`)).emergency.id}/escalate`);

await step("trusted contact acknowledges; alert stays open (not resolved)", async () => {
  const { page, ctx } = await session("contact");
  await page.goto(`${APP}/contact/alerts/${alertId}`);
  await page.getByRole("button", { name: /acknowledge/i }).click();
  await expect(page.getByText(/still open until resolved/i).first()).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: /resolve/i })).toHaveCount(0);
  await ctx.close();
});

await step("caregiver resolves with a note; timeline shows the actor", async () => {
  const { page, ctx } = await session("caregiver", 390);
  await page.goto(`${APP}/caregiver/alerts/${alertId}`);
  await page.getByRole("button", { name: /^resolve$/i }).click();
  await page.getByLabel(/resolution note/i).fill("Checked in person (QA).");
  await page.getByRole("dialog").getByRole("button", { name: /^resolve$/i }).click();
  await expect(page.getByText(/Resolved by a caregiver/i)).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(/by Kavita Rao/)).toBeVisible();
  await ctx.close();
});

await step("elder records a due dose with 'I took it'", async () => {
  const meds = await api(cg, "GET", `/elders/${(await api(cg, "GET", "/elders"))[0].id}/medications`);
  const due = meds.flatMap((m) => m.doses).find((d) => ["DUE", "UPCOMING", "MISSED"].includes(d.status) && new Date(d.scheduledFor).getTime() <= Date.now() + 15 * 60000);
  if (!due) {
    results.push("SKIP elder dose confirmation (no dose due right now)");
    return "skip";
  }
  const { page, ctx } = await session("elder");
  await page.goto(`${APP}/elder/medications`);
  await page.getByRole("button", { name: /I took/i }).first().click();
  await expect(page.getByText(/recorded as taken/i)).toBeVisible({ timeout: 10000 });
  await ctx.close();
});

await step("elder SOS requires confirmation, shows the active state, and \"I'm OK\" cancels it", async () => {
  const { page, ctx } = await session("elder");
  await page.goto(`${APP}/elder/emergency`);
  await page.getByRole("button", { name: /get help now/i }).click();
  await expect(page.getByText(/send a help request to your caregiver?/i)).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: /get help now/i })).toBeVisible();
  await page.getByRole("button", { name: /get help now/i }).click();
  await page.getByRole("button", { name: /yes, send it/i }).click();
  await expect(page.getByRole("button", { name: /I'm OK — cancel help/i })).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: /I'm OK — cancel help/i }).click();
  await page.getByRole("button", { name: /yes, I'm OK/i }).click();
  await expect(page.getByText(/everyone has been told you're OK/i)).toBeVisible({ timeout: 10000 });
  await ctx.close();
});

await step("admin registers a device through the dialog", async () => {
  const { page, ctx } = await session("admin", 1440);
  await page.goto(`${APP}/admin/devices`);
  const id = `QA-${Date.now().toString().slice(-6)}`;
  await page.getByRole("button", { name: /register device/i }).click();
  await page.getByLabel(/device identifier/i).fill(id);
  await page.getByRole("dialog").getByRole("button", { name: /^register$/i }).click();
  await expect(page.getByText(id)).toBeVisible({ timeout: 10000 });
  await ctx.close();
});

await step("admin is refused elder clinical pages", async () => {
  const { page, ctx } = await session("admin", 1440);
  await page.goto(`${APP}/caregiver`);
  await page.waitForURL(/\/admin/);
  await ctx.close();
});

// Leave no open emergency behind.
for (const a of (await api(cg, "GET", "/alerts?open=true&limit=50")) ?? []) await api(cg, "POST", `/alerts/${a.id}/resolve`, { resolutionNote: "QA cleanup" });
await browser.close();
console.log(results.join("\n"));
