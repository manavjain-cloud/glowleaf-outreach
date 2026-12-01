/**
 * Synthetic workbook builder for tests. All rows produced here are TEST DATA — they are never
 * written into the supplied Glowleaf template.
 */
import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const TEMPLATE_PATH = path.resolve(__dirname, "../../fixtures/Glowleaf_Input_Template.xlsx");
export const readTemplate = () => readFile(TEMPLATE_PATH);

export const CREATOR_HEADER = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
export const INVITE_HEADER = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

type Cell = ExcelJS.CellValue;
export interface BookSpec {
  creators?: Cell[][] | null;
  invitations?: Cell[][] | null;
  creatorHeader?: string[];
  inviteHeader?: string[];
  creatorSheetName?: string;
  inviteSheetName?: string;
}

export async function buildWorkbook(spec: BookSpec): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  if (spec.creators !== null) {
    const ws = wb.addWorksheet(spec.creatorSheetName ?? "Creators");
    ws.addRow(spec.creatorHeader ?? CREATOR_HEADER);
    for (const r of spec.creators ?? []) ws.addRow(r);
  }
  if (spec.invitations !== null) {
    const ws = wb.addWorksheet(spec.inviteSheetName ?? "Invitations");
    ws.addRow(spec.inviteHeader ?? INVITE_HEADER);
    for (const r of spec.invitations ?? []) ws.addRow(r);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A synthetic 4-creator campaign used by integration and e2e tests (clearly fake addresses). */
export const SYNTHETIC_CREATORS: Cell[][] = [
  ["T001", "Test Creator A", "creator.a@glowleaf.test", "Skincare", 10000, 14000],
  ["T002", "Test Creator B", "creator.b@glowleaf.test", "Beauty", 8000, 11000],
  ["T003", "Test Creator C", "creator.c@glowleaf.test", "Wellness", 12000, 15000],
  ["T004", "Test Creator D", "creator.d@glowleaf.test", "Lifestyle", 9000, 12000],
];
export const SYNTHETIC_INVITES: Cell[][] = [
  ["INV-001", "T001", "Test Serum Launch", "1 Reel and 2 Stories", "2026-12-15", "manager@glowleaf.test"],
  ["INV-002", "T002", "Test Serum Launch", "1 Reel", "2026-12-15", "manager@glowleaf.test"],
  ["INV-003", "T003", "Test Serum Launch", "3 Stories", "2026-12-16", "manager@glowleaf.test"],
  ["INV-004", "T004", "Test Serum Launch", "1 Reel and 1 Story", "2026-12-16", "manager@glowleaf.test"],
];
export const syntheticWorkbook = () => buildWorkbook({ creators: SYNTHETIC_CREATORS, invitations: SYNTHETIC_INVITES });
