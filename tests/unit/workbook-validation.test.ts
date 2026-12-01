import { describe, expect, it } from "vitest";
import { parseAndValidateWorkbook } from "@/server/workbook/validate";
import { buildWorkbook, readTemplate, SYNTHETIC_CREATORS, SYNTHETIC_INVITES, syntheticWorkbook } from "../helpers/workbooks";

const TODAY = "2026-12-01";
const validate = async (buf: Buffer) => parseAndValidateWorkbook(buf, { today: TODAY });
const errorFields = (r: Awaited<ReturnType<typeof validate>>) => r.errors.map((e) => `${e.sheet}:${e.row ?? "-"}:${e.field ?? "-"}`);

describe("the supplied Glowleaf template", () => {
  it("parses both sheets and joins on creator_id", async () => {
    const r = await validate(await readTemplate());
    expect(r.valid).toBe(true);
    expect(r.sheetsFound).toEqual(["Creators", "Invitations"]);
    expect(r.data?.creators).toEqual([
      { rowNumber: 2, creatorCode: "C001", name: "Riya Kapoor", email: "riya.kapoor@example.com", niche: "Skincare", standardFee: 10000, maxFee: 14000 },
    ]);
    expect(r.data?.invitations).toEqual([
      { rowNumber: 2, inviteCode: "INV-001", creatorCode: "C001", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15", managerEmail: "manager@example.com" },
    ]);
    // placeholder example.com addresses are flagged (live mode refuses them)
    expect(r.warnings.some((w) => /placeholder/.test(w.problem))).toBe(true);
  });
});

describe("all-or-nothing validation (PDF: nothing goes out if the file is wrong)", () => {
  it("accepts the synthetic 4-invite workbook", async () => {
    const r = await validate(await syntheticWorkbook());
    expect(r.valid).toBe(true);
    expect(r.data?.invitations).toHaveLength(4);
  });
  it("missing Invitations sheet → invalid, no data", async () => {
    const r = await validate(await buildWorkbook({ creators: SYNTHETIC_CREATORS, invitations: null }));
    expect(r.valid).toBe(false);
    expect(r.data).toBeNull();
    expect(r.errors[0].problem).toMatch(/Required sheet "Invitations" is missing/);
  });
  it("invitation for a creator not on the list → invalid", async () => {
    const inv = [...SYNTHETIC_INVITES, ["INV-005", "T999", "Test Serum Launch", "1 Reel", "2026-12-15", "manager@glowleaf.test"]];
    const r = await validate(await buildWorkbook({ creators: SYNTHETIC_CREATORS, invitations: inv }));
    expect(r.valid).toBe(false);
    expect(r.data).toBeNull();
    expect(r.errors).toEqual([expect.objectContaining({ sheet: "Invitations", row: 6, field: "creator_id" })]);
  });
  it("creator with no email → invalid", async () => {
    const cr = SYNTHETIC_CREATORS.map((r, i) => (i === 1 ? [r[0], r[1], "", r[3], r[4], r[5]] : r));
    const r = await validate(await buildWorkbook({ creators: cr, invitations: SYNTHETIC_INVITES }));
    expect(r.valid).toBe(false);
    expect(errorFields(r)).toEqual(["Creators:3:email"]);
  });
  it("invitation with no manager email → invalid", async () => {
    const inv = SYNTHETIC_INVITES.map((r, i) => (i === 2 ? [...r.slice(0, 5), null] : r));
    const r = await validate(await buildWorkbook({ creators: SYNTHETIC_CREATORS, invitations: inv }));
    expect(errorFields(r)).toEqual(["Invitations:4:manager_email"]);
  });
  it("maximum fee below standard fee → invalid", async () => {
    const cr = [["T001", "Test Creator A", "creator.a@glowleaf.test", "Skincare", 10000, 9000]];
    const r = await validate(await buildWorkbook({ creators: cr, invitations: [SYNTHETIC_INVITES[0]] }));
    expect(r.errors[0]).toMatchObject({ field: "max_fee", row: 2 });
  });
  it("reports every problem with sheet, row, field and a suggestion", async () => {
    const cr = [
      ["T001", "A", "not-an-email", "Skincare", "ten", -5],
      ["T001", "", "b@glowleaf.test", "Skincare", null, 100],
    ];
    const inv = [
      ["INV-001", "T001", "", "", "15/12/2026", "bad@"],
      ["INV-001", "T001", "Camp", "1 Reel", "2026-02-30", "manager@glowleaf.test"],
    ];
    const r = await validate(await buildWorkbook({ creators: cr, invitations: inv }));
    expect(r.valid).toBe(false);
    for (const e of r.errors) {
      expect(e.sheet).toBeTruthy();
      expect(e.problem).toBeTruthy();
      expect(e.suggestion).toBeTruthy();
    }
    const f = errorFields(r);
    expect(f).toEqual(
      expect.arrayContaining([
        "Creators:2:email", "Creators:2:standard_fee", "Creators:2:max_fee",
        "Creators:3:creator_id", "Creators:3:name", "Creators:3:standard_fee",
        "Invitations:2:campaign", "Invitations:2:deliverables", "Invitations:2:post_deadline", "Invitations:2:manager_email",
        "Invitations:3:invite_id", "Invitations:3:post_deadline",
      ]),
    );
  });
  it("missing columns are reported against row 1", async () => {
    const r = await validate(await buildWorkbook({ creators: [["T001", "A", "a@glowleaf.test", "x", 1]], creatorHeader: ["creator_id", "name", "email", "niche", "standard_fee"], invitations: [SYNTHETIC_INVITES[0]] }));
    expect(r.errors).toEqual(expect.arrayContaining([expect.objectContaining({ sheet: "Creators", row: 1, field: "max_fee" })]));
  });
  it("duplicate creator+campaign invitation → invalid", async () => {
    const inv = [SYNTHETIC_INVITES[0], ["INV-009", "T001", "Test Serum Launch", "1 Reel", "2026-12-15", "manager@glowleaf.test"]];
    const r = await validate(await buildWorkbook({ creators: SYNTHETIC_CREATORS, invitations: inv }));
    expect(r.errors[0].problem).toMatch(/Duplicate invitation/);
  });
  it("non-xlsx files are rejected", async () => {
    const r = await validate(Buffer.from("creator_id,name\nC001,Riya"));
    expect(r.valid).toBe(false);
    expect(r.errors[0].problem).toMatch(/not an \.xlsx/);
  });
  it("a workbook with headers but no rows is not usable", async () => {
    const r = await validate(await buildWorkbook({ creators: [], invitations: [] }));
    expect(r.valid).toBe(false);
    expect(r.errors.map((e) => e.sheet)).toEqual(["Creators", "Invitations"]);
  });
});

describe("tolerant reading of real Excel cells", () => {
  it("accepts true date cells, hyperlinked emails, rich text, and formula results (with warnings)", async () => {
    const cr = [["T001", { richText: [{ text: "Test " }, { text: "Creator" }] }, { text: "creator.a@glowleaf.test", hyperlink: "mailto:creator.a@glowleaf.test" }, "Skincare", { formula: "5000*2", result: 10000 }, 14000]];
    const inv = [["INV-001", "T001", "Camp", "1 Reel", new Date(Date.UTC(2026, 11, 15)), "manager@glowleaf.test"]];
    const r = await validate(await buildWorkbook({ creators: cr, invitations: inv }));
    expect(r.valid).toBe(true);
    expect(r.data?.creators[0]).toMatchObject({ name: "Test Creator", email: "creator.a@glowleaf.test", standardFee: 10000 });
    expect(r.data?.invitations[0].postDeadline).toBe("2026-12-15");
    expect(r.warnings.some((w) => /formula/.test(w.problem))).toBe(true);
  });
  it("matches sheet names case-insensitively with a warning, and warns on extra columns", async () => {
    const r = await validate(await buildWorkbook({
      creators: [["T001", "A", "a@glowleaf.test", "x", 1, 2, "note"]],
      creatorHeader: ["creator_id", "name", "email", "niche", "standard_fee", "max_fee", "notes"],
      invitations: [["INV-001", "T001", "Camp", "1 Reel", "2026-12-15", "m@glowleaf.test"]],
      creatorSheetName: "creators",
    }));
    expect(r.valid).toBe(true);
    expect(r.warnings.map((w) => w.problem).join(" ")).toMatch(/matched to the expected name.*Unexpected column "notes"/s);
  });
  it("past deadlines warn; control characters are stripped", async () => {
    const inv = [["INV-001", "T001", "Camp\r\nBcc: x@evil.test", "1 Reel", "2026-01-01", "m@glowleaf.test"]];
    const r = await validate(await buildWorkbook({ creators: [SYNTHETIC_CREATORS[0]], invitations: inv }));
    expect(r.data?.invitations[0].campaign).toBe("Camp Bcc: x@evil.test");
    expect(r.warnings.some((w) => /in the past/.test(w.problem))).toBe(true);
  });
});
