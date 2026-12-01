/**
 * End-to-end manager journey in DEMO mode (mock classifier standing in for Gemini; simulated email).
 * Synthetic workbooks generated here are TEST DATA and are never written into the supplied template.
 */
import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { E2E_EMAIL, E2E_PASSWORD } from "./test-env";

const TEMPLATE = path.resolve(__dirname, "../fixtures/Glowleaf_Input_Template.xlsx");
const TMP = path.resolve(__dirname, "../test-results/e2e-workbooks");

async function workbook(name: string, creators: unknown[][], invitations: unknown[][] | null) {
  const wb = new ExcelJS.Workbook();
  const c = wb.addWorksheet("Creators");
  c.addRow(["creator_id", "name", "email", "niche", "standard_fee", "max_fee"]);
  creators.forEach((r) => c.addRow(r));
  if (invitations) {
    const i = wb.addWorksheet("Invitations");
    i.addRow(["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"]);
    invitations.forEach((r) => i.addRow(r));
  }
  mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, name);
  writeFileSync(file, Buffer.from(await wb.xlsx.writeBuffer()));
  return file;
}

async function upload(page: Page, file: string) {
  await page.goto("/campaigns/new");
  await page.getByTestId("file-input").setInputFiles(file);
  await page.waitForURL(/\/campaigns\/new\?upload=/);
}

async function simulate(page: Page, inviteCode: string, scenarioLabel: string) {
  const panel = page.locator("form", { has: page.getByRole("button", { name: "Send simulated reply" }) });
  const select = panel.locator("#sim-inv");
  const value = await select.locator("option", { hasText: `${inviteCode} ·` }).getAttribute("value");
  await select.selectOption(value!);
  await panel.getByRole("radio", { name: scenarioLabel, exact: true }).click();
  await panel.getByRole("button", { name: "Send simulated reply" }).click();
  await expect(page.getByText(/Simulated reply processed/).first()).toBeVisible();
}

const statusCell = (page: Page, code: string) => page.getByTestId(`row-${code}`);

test.describe.configure({ mode: "serial" });

test("manager journey: login → validate → launch → negotiate → escalate → decide → summary", async ({ page }) => {
  // 1. Authentication — no public registration, wrong password refused.
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.locator('form[data-hydrated="true"]').waitFor();
  await page.getByLabel("Manager email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Creator\s*Partnerships/i })).toBeVisible();

  // 2. Timing must be configured before any launch (never hardcoded).
  await page.goto("/settings");
  await page.getByLabel("Wait before the one reminder (minutes)").fill("50");
  await page.getByLabel("Wait after the reminder before NO_RESPONSE (minutes)").fill("50");
  await page.getByRole("button", { name: "Save timing policy" }).click();
  await expect(page.getByText(/Timing policy saved/).first()).toBeVisible();

  // 3. Invalid workbook → all-or-nothing: errors listed, nothing sent.
  const bad = await workbook("invalid.xlsx", [["T001", "Test Creator A", "creator.a@glowleaf.test", "Skincare", 10000, 14000]], [
    ["INV-001", "T001", "Test Launch", "1 Reel", "2026-12-15", "manager@glowleaf.test"],
    ["INV-002", "T404", "Test Launch", "1 Reel", "2026-12-15", "manager@glowleaf.test"],
  ]);
  await upload(page, bad);
  await expect(page.getByRole("heading", { name: "Nothing was sent" })).toBeVisible();
  await expect(page.getByText('Creator "T404" is not on the Creators sheet.')).toBeVisible();
  await expect(page.getByRole("link", { name: /Validation report/ })).toBeVisible();

  // 4. The supplied template → preview → launch in demo mode.
  await upload(page, TEMPLATE);
  await expect(page.getByRole("heading", { name: "Review & launch" })).toBeVisible();
  await expect(page.getByText("Riya Kapoor").first()).toBeVisible();
  await expect(page.getByText("riya.kapoor@example.com").first()).toBeVisible();
  await page.getByRole("button", { name: /Launch demo campaign/ }).click();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Glow Serum Launch" })).toBeVisible();
  await expect(statusCell(page, "INV-001")).toContainText("Awaiting reply");

  // 5. Initial invitation generated exactly as specified.
  await statusCell(page, "INV-001").getByRole("link", { name: "Open" }).click();
  await expect(page.getByText("[INV-001] Glowleaf Collaboration Opportunity | Glow Serum Launch").first()).toBeVisible();
  await expect(page.getByText(/Proposed collaboration fee: 10000/).first()).toBeVisible();
  await page.goBack();

  // 6. Above max → one counter at max → accept → CONFIRMED at 14000.
  await simulate(page, "INV-001", "Request above maximum");
  await expect(statusCell(page, "INV-001")).toContainText("Negotiating");
  await simulate(page, "INV-001", "Accept maximum counteroffer");
  await expect(statusCell(page, "INV-001")).toContainText("Confirmed");
  await expect(page.getByTestId("summary-lines")).toHaveText("INV-001 | CONFIRMED | 14000");

  // 7. A four-creator synthetic campaign covering escalation, decline, unclear and silence.
  const four = await workbook("four.xlsx", [
    ["T001", "Test Creator A", "creator.a@glowleaf.test", "Skincare", 10000, 14000],
    ["T002", "Test Creator B", "creator.b@glowleaf.test", "Beauty", 8000, 11000],
    ["T003", "Test Creator C", "creator.c@glowleaf.test", "Wellness", 12000, 15000],
    ["T004", "Test Creator D", "creator.d@glowleaf.test", "Lifestyle", 9000, 12000],
  ], [
    ["INV-101", "T001", "Test Serum Launch", "1 Reel and 2 Stories", "2026-12-20", "manager@glowleaf.test"],
    ["INV-102", "T002", "Test Serum Launch", "1 Reel", "2026-12-20", "manager@glowleaf.test"],
    ["INV-103", "T003", "Test Serum Launch", "3 Stories", "2026-12-21", "manager@glowleaf.test"],
    ["INV-104", "T004", "Test Serum Launch", "1 Reel and 1 Story", "2026-12-21", "manager@glowleaf.test"],
  ]);
  await upload(page, four);
  await page.getByRole("button", { name: /Launch demo campaign/ }).click();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
  const campaignUrl = page.url();

  await simulate(page, "INV-101", "Request advertising rights");
  await expect(statusCell(page, "INV-101")).toContainText("Escalated");
  await simulate(page, "INV-102", "Decline");
  await expect(statusCell(page, "INV-102")).toContainText("Declined");
  await simulate(page, "INV-104", "Unclear reply");
  await expect(statusCell(page, "INV-104")).toContainText("Awaiting clarification");
  await simulate(page, "INV-104", "Unclear reply");
  await expect(statusCell(page, "INV-104")).toContainText("Declined");

  // 8. Reminder processing: first fast-forward → one reminder; second → NO_RESPONSE.
  await page.getByRole("button", { name: /skip waiting time/ }).click();
  await expect(statusCell(page, "INV-103")).toContainText("Reminder sent");
  await page.getByRole("button", { name: /skip waiting time/ }).click();
  await expect(statusCell(page, "INV-103")).toContainText("No response");

  // Summary sent once every invitation is final (escalated counts as final for the AI workflow).
  await expect(page.getByTestId("summary-lines")).toHaveText(
    ["INV-101 | ESCALATED | -", "INV-102 | DECLINED | -", "INV-103 | NO_RESPONSE | -", "INV-104 | DECLINED | -"].join("\n"),
  );

  await page.screenshot({ path: "test-results/tour/journey-campaign.png", fullPage: true });

  // 9. Manager decision on the escalation: exact terms required; fee capped at max.
  await page.goto("/escalations");
  const card = page.locator("[id]", { hasText: "INV-101" }).filter({ has: page.getByRole("button", { name: "Record decision" }) }).first();
  // Re-select until the hydrated form reacts (the terms field appears).
  await expect(async () => {
    await card.getByLabel("Decision").selectOption("APPROVE_TERMS");
    await expect(card.getByLabel("Exact approved terms")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await card.getByLabel(/Fee to proceed at/).fill("15000");
  await card.getByRole("button", { name: "Record decision" }).click();
  await expect(card.getByText(/Cannot exceed the approved maximum/)).toBeVisible();
  await expect(card.getByText(/Write the exact terms/)).toBeVisible();
  await card.getByLabel(/Fee to proceed at/).fill("10000");
  await card.getByLabel("Exact approved terms").fill("Paid usage of the Reel on Meta ads for 30 days from posting.");
  await card.getByRole("button", { name: "Record decision" }).click();
  await expect(page.getByText(/Decision recorded/).first()).toBeVisible();
  await expect(page.getByText(/ESCALATED → CONFIRMED/)).toBeVisible();

  // The creator had already said yes at 10000, so approving the exact terms at that fee confirms the deal.
  await page.goto(campaignUrl);
  await expect(statusCell(page, "INV-101")).toContainText("Confirmed");
  await statusCell(page, "INV-101").getByRole("link", { name: "Open" }).click();
  await expect(page.getByText(/Additional terms approved by our team: Paid usage of the Reel on Meta ads/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/tour/journey-invitation.png", fullPage: true });

  // 10. Reports and activity history.
  await page.goto("/reports");
  await expect(page.getByText("INV-101 | CONFIRMED | 10000")).toBeVisible();
  await page.goto("/activity");
  await expect(page.getByText("Manager decision applied").first()).toBeVisible();
  await expect(page.getByText("Simulated reply injected (demo)").first()).toBeVisible();
});

test("opt-out is global: a later campaign never emails the creator", async ({ page }) => {
  await page.goto("/login");
  await page.locator('form[data-hydrated="true"]').waitFor();
  await page.getByLabel("Manager email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  const one = await workbook("optout.xlsx", [["T009", "Test Creator Z", "creator.z@glowleaf.test", "Skincare", 5000, 7000]], [["INV-901", "T009", "Opt-out Test", "1 Reel", "2026-12-20", "manager@glowleaf.test"]]);
  await upload(page, one);
  await page.getByRole("button", { name: /Launch demo campaign/ }).click();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
  await simulate(page, "INV-901", "Opt out");
  await expect(statusCell(page, "INV-901")).toContainText("Declined");
  await upload(page, one);
  await expect(page.getByText(/previously opted out/)).toBeVisible();
  await page.getByRole("button", { name: /Launch demo campaign/ }).click();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
  await expect(statusCell(page, "INV-901")).toContainText("Declined");
  await statusCell(page, "INV-901").getByRole("link", { name: "Open" }).click();
  await expect(page.getByText("No email was sent to this creator.")).toBeVisible();
  await expect(page.getByText("R9_ALREADY_SUPPRESSED").first()).toBeVisible();
});
