/**
 * Records a captioned product tour (< 90 s) of the app running at TOUR_URL (default http://localhost:3100,
 * started with: E2E_REQUIRE_LOGIN=false npx tsx scripts/dev-test-server.ts --prod).
 * All creators in the tour are SYNTHETIC demo data. The Settings page is configured off-camera and never shown.
 * Output: media/glowleaf-tour.webm
 */
import { chromium, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const BASE = process.env.TOUR_URL ?? "http://localhost:3100";
const OUT_DIR = path.resolve("media");
const TMP = path.resolve("test-results/tour-video");
const W = 1280, H = 720;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function workbook(name: string, creators: unknown[][], invitations: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const c = wb.addWorksheet("Creators");
  c.addRow(["creator_id", "name", "email", "niche", "standard_fee", "max_fee"]);
  creators.forEach((r) => c.addRow(r));
  const i = wb.addWorksheet("Invitations");
  i.addRow(["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"]);
  invitations.forEach((r) => i.addRow(r));
  mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, name);
  writeFileSync(file, Buffer.from(await wb.xlsx.writeBuffer()));
  return file;
}

// Caption overlay that survives navigations (restored from sessionStorage on every page load).
const OVERLAY = `(() => {
  const render = () => {
    let el = document.getElementById('__tourcap');
    const data = JSON.parse(sessionStorage.getItem('__tourcap') || 'null');
    if (!data) { el && el.remove(); return; }
    if (!el) {
      el = document.createElement('div'); el.id = '__tourcap';
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;max-width:1040px;width:calc(100% - 80px);' +
        'background:rgba(5,8,6,.86);border:1px solid rgba(141,187,120,.45);border-radius:18px;padding:16px 24px;backdrop-filter:blur(8px);' +
        'box-shadow:0 20px 60px -20px rgba(63,121,82,.8);font-family:Geist,Inter,system-ui,sans-serif;color:#F5F8F2;pointer-events:none;';
      document.documentElement.appendChild(el);
    }
    el.innerHTML = (data.step ? '<div style="font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#8DBB78;margin-bottom:6px">' + data.step + '</div>' : '') +
      '<div style="font-size:21px;line-height:1.35;font-weight:500">' + data.text + '</div>';
  };
  window.__renderCap = render;
  document.addEventListener('DOMContentLoaded', render);
  if (document.readyState !== 'loading') render();
})();`;

async function caption(page: Page, step: string, text: string) {
  await page.evaluate(({ step, text }) => {
    sessionStorage.setItem("__tourcap", JSON.stringify({ step, text }));
    (window as unknown as { __renderCap: () => void }).__renderCap();
  }, { step, text });
}

async function card(page: Page, title: string, sub: string, ms: number) {
  await page.evaluate(({ title, sub }) => {
    const el = document.createElement("div");
    el.id = "__tourcard";
    el.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;" +
      "background:radial-gradient(ellipse at 30% 30%,#1f3a28,#050806 65%);color:#F5F8F2;font-family:Geist,Inter,system-ui,sans-serif;text-align:center;padding:40px";
    el.innerHTML = `<div style="font-size:12px;font-weight:700;letter-spacing:.25em;color:#8DBB78">GLOWLEAF · CREATOR PARTNERSHIPS</div>` +
      `<div style="font-size:64px;font-weight:900;text-transform:uppercase;line-height:.95;letter-spacing:-.02em;max-width:1000px">${title}</div>` +
      `<div style="font-size:22px;font-weight:300;color:#A1ADA1;max-width:860px;line-height:1.4">${sub}</div>`;
    document.documentElement.appendChild(el);
  }, { title, sub });
  await pause(ms);
  await page.evaluate(() => document.getElementById("__tourcard")?.remove());
}

async function simulate(page: Page, inviteCode: string, scenario: string) {
  const panel = page.locator("form", { has: page.getByRole("button", { name: "Send simulated reply" }) });
  await panel.scrollIntoViewIfNeeded();
  const select = panel.locator("#sim-inv");
  const value = await select.locator("option", { hasText: `${inviteCode} ·` }).getAttribute("value");
  await select.selectOption(value!);
  await panel.getByRole("radio", { name: scenario, exact: true }).click();
  await pause(500);
  await panel.getByRole("button", { name: "Send simulated reply" }).click();
  await page.getByText(/Simulated reply processed/).first().waitFor();
}

async function smoothScroll(page: Page, to: number | "bottom", ms = 1200) {
  // Passed as a string: tsx's keepNames helper (__name) does not exist inside the page.
  const target = to === "bottom" ? "document.documentElement.scrollHeight - window.innerHeight" : String(to);
  await page.evaluate(`new Promise((done) => {
    const start = window.scrollY, end = ${target}, t0 = performance.now();
    const tick = (t) => { const k = Math.min(1, (t - t0) / ${ms}); window.scrollTo(0, start + (end - start) * (0.5 - Math.cos(Math.PI * k) / 2)); if (k < 1) requestAnimationFrame(tick); else done(); };
    requestAnimationFrame(tick);
  })`);
}

async function scrollTo(page: Page, selector: string, offset = 90) {
  const y = await page.locator(selector).first().evaluate((el, off) => el.getBoundingClientRect().top + window.scrollY - off, offset);
  await smoothScroll(page, Math.max(0, y), 900);
}

async function main() {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome", headless: true });

  // ---- off-camera preparation: timing policy (Settings is never shown in the video) + warm-up ----
  const prep = await browser.newPage({ viewport: { width: W, height: H } });
  await prep.goto(`${BASE}/settings`);
  await prep.waitForLoadState("networkidle");
  await prep.getByLabel("Wait before the one reminder (minutes)").fill("50");
  await prep.getByLabel("Wait after the reminder before NO_RESPONSE (minutes)").fill("50");
  await prep.getByRole("button", { name: "Save timing policy" }).click();
  await prep.getByText(/Timing policy saved|Saved/).first().waitFor({ timeout: 15000 }).catch(() => console.log("timing toast not seen (may already be configured)"));
  for (const p of ["/", "/campaigns/new", "/escalations", "/reports", "/readiness"]) { await prep.goto(`${BASE}${p}`); await prep.waitForLoadState("networkidle"); }
  await prep.close();

  const good = await workbook("Glow_Serum_Launch.xlsx", [
    ["C101", "Aanya (demo)", "aanya@glowleaf.test", "Skincare", 10000, 14000],
    ["C102", "Kabir (demo)", "kabir@glowleaf.test", "Beauty", 8000, 11000],
    ["C103", "Meera (demo)", "meera@glowleaf.test", "Wellness", 12000, 15000],
    ["C104", "Rohan (demo)", "rohan@glowleaf.test", "Lifestyle", 9000, 12000],
  ], [
    ["INV-001", "C101", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-20", "manager@glowleaf.test"],
    ["INV-002", "C102", "Glow Serum Launch", "1 Reel", "2026-12-20", "manager@glowleaf.test"],
    ["INV-003", "C103", "Glow Serum Launch", "3 Stories", "2026-12-21", "manager@glowleaf.test"],
    ["INV-004", "C104", "Glow Serum Launch", "1 Reel and 1 Story", "2026-12-21", "manager@glowleaf.test"],
  ]);
  const bad = await workbook("Broken_Workbook.xlsx", [["C101", "Aanya (demo)", "", "Skincare", 10000, 14000]], [
    ["INV-001", "C101", "Glow Serum Launch", "1 Reel", "2026-12-20", "manager@glowleaf.test"],
    ["INV-002", "C999", "Glow Serum Launch", "1 Reel", "2026-12-20", ""],
  ]);

  rmSync(TMP + "/raw", { recursive: true, force: true });
  const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: TMP + "/raw", size: { width: W, height: H } } });
  await context.addInitScript(OVERLAY);
  const page = await context.newPage();
  const t0 = Date.now();
  const mark = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${s}`);

  // 1. Intro
  await page.goto(`${BASE}/`);
  await card(page, "Close creator deals in a day", "Upload one workbook. The agent invites every creator, negotiates inside your approved fees, and asks you only when a decision is yours.", 4500);
  await caption(page, "Overview", "Your dashboard: every campaign, every invitation, and live results — all from the database.");
  await pause(2500);
  await smoothScroll(page, 560, 1400);
  await pause(1800);
  mark("overview");

  // 2. Validation stops a bad file
  await page.goto(`${BASE}/campaigns/new`);
  await caption(page, "Step 1 · Upload", "Start with one Excel file: a Creators sheet and an Invitations sheet.");
  await pause(2000);
  await page.getByTestId("file-input").setInputFiles(bad);
  await page.waitForURL(/upload=/);
  await caption(page, "Safety check", "The whole file is checked first. One mistake — a missing email, an unknown creator — and nothing is sent to anyone.");
  await pause(2200);
  await scrollTo(page, "table");
  await pause(2600);
  mark("invalid");

  // 3. Valid file → preview → launch
  await page.goto(`${BASE}/campaigns/new`);
  await page.getByTestId("file-input").setInputFiles(good);
  await page.waitForURL(/upload=/);
  await caption(page, "Step 2 · Review", "A clean file shows a preview: creators, fees and the maximum budget you approved.");
  await pause(2400);
  await scrollTo(page, "table");
  await pause(1800);
  await smoothScroll(page, "bottom", 1000);
  await caption(page, "Step 3 · Launch", "Launch. Every creator is emailed their standard fee — demo mode uses a simulated inbox, so no real email goes out.");
  await pause(2200);
  await page.getByRole("button", { name: /Launch demo campaign/ }).click();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
  const campaignUrl = page.url();
  await caption(page, "Campaign", "Each invitation is tracked on its own, with live status and the two targets: summary in 2 hours, deals in a day.");
  await pause(3000);
  mark("launched");

  // 4. Negotiation inside the limit
  await scrollTo(page, "[data-testid=row-INV-001]", 260);
  await caption(page, "Step 4 · AI negotiates", "Aanya asks for 16,500 — above her approved 14,000. The agent counters once, at exactly 14,000. Never more.");
  await simulate(page, "INV-001", "Request above maximum");
  await scrollTo(page, "[data-testid=row-INV-001]", 260);
  await pause(2200);
  await simulate(page, "INV-001", "Accept maximum counteroffer");
  await caption(page, "Confirmed", "She accepts 14,000, so the deal is confirmed. The AI reads each reply; fixed rules decide the money.");
  await scrollTo(page, "[data-testid=row-INV-001]", 260);
  await pause(2600);
  mark("negotiated");

  // 5. Exceptions, decline, unclear, silence
  await caption(page, "Your call", "Kabir wants to reuse the content in paid ads. That's outside the agent's authority, so it goes to you.");
  await simulate(page, "INV-002", "Request advertising rights");
  await simulate(page, "INV-004", "Decline");
  await scrollTo(page, "[data-testid=row-INV-001]", 260);
  await pause(2600);
  await caption(page, "No reply?", "Meera stays silent: she gets exactly one reminder, then is marked No response. Demo mode can skip the wait.");
  await page.getByRole("button", { name: /skip waiting time/ }).click();
  await page.getByText(/Fast-forwarded/).first().waitFor();
  await page.getByRole("button", { name: /skip waiting time/ }).click();
  await page.getByTestId("row-INV-003").getByText("No response").waitFor();
  await scrollTo(page, "[data-testid=row-INV-001]", 260);
  await pause(1800);
  mark("exceptions");

  // 6. One summary
  await scrollTo(page, "[data-testid=summary-lines]", 200);
  await caption(page, "Step 5 · One summary", "When every invitation is accounted for, you get one email: one line per creator.");
  await pause(3600);
  mark("summary");

  // 7. Invitation detail
  await page.goto(campaignUrl);
  await page.getByTestId("row-INV-001").getByRole("link", { name: "Open" }).click();
  await page.waitForURL(/\/invitations\//);
  await caption(page, "Full history", "Open any creator to see the email thread, how the AI read each reply, and which rule was applied.");
  await pause(2200);
  await smoothScroll(page, 520, 1600);
  await pause(2200);
  mark("detail");

  // 8. Escalation decision
  await page.goto(`${BASE}/escalations`);
  await caption(page, "Step 6 · Decide exceptions", "Escalations show the creator's exact words. Approve, reject or offer an alternative — the fee can never exceed the maximum.");
  await pause(2400);
  const esc = page.locator("[id]", { hasText: "INV-002" }).filter({ has: page.getByRole("button", { name: "Record decision" }) }).first();
  await esc.getByLabel("Decision").selectOption("APPROVE_TERMS");
  await esc.getByLabel("Exact approved terms").waitFor();
  await esc.scrollIntoViewIfNeeded();
  await esc.getByLabel("Exact approved terms").pressSequentially("Paid usage on Meta for 30 days.", { delay: 30 });
  await caption(page, "Your decision", "Write the exact terms you approve. The agent then confirms the deal with the creator.");
  await pause(2600);
  await esc.getByRole("button", { name: "Record decision" }).click();
  await page.getByText(/Decision recorded/).first().waitFor();
  await pause(2200);
  mark("decided");

  // 9. Outro
  await caption(page, "", "");
  await page.evaluate(() => sessionStorage.removeItem("__tourcap"));
  await page.evaluate(() => (window as unknown as { __renderCap: () => void }).__renderCap());
  await card(page, "Upload. Launch. Decide only exceptions.", "Every invitation ends Confirmed, Declined, No response or Escalated — within the fees you approved.", 4000);
  mark("end");

  const video = page.video();
  await context.close();
  await browser.close();
  mkdirSync(OUT_DIR, { recursive: true });
  const target = path.join(OUT_DIR, "glowleaf-tour.webm");
  rmSync(target, { force: true });
  renameSync(await video!.path(), target);
  console.log(`Saved ${target} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
