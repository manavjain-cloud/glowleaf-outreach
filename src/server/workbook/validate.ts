/**
 * Workbook parsing + all-or-nothing preflight validation (PDF R13).
 * Formulas are never executed; cached results are read and flagged. If any error is found the
 * result carries no data at all, so nothing downstream can partially start outreach.
 */
import ExcelJS from "exceljs";
import { toNumber } from "../rules/fees";
import {
  CREATOR_COLUMNS,
  INVITATION_COLUMNS,
  MAX_INVITATIONS,
  SHEET_CREATORS,
  SHEET_INVITATIONS,
  type CreatorRow,
  type InvitationRow,
  type WorkbookIssue,
  type WorkbookValidationResult,
} from "./types";

type Raw = string | number | Date | boolean | null;
interface RawCell {
  value: Raw;
  formula: boolean;
  error: boolean;
}

const EMAIL_RE = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[A-Za-z]{2,}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,39}$/;
const PLACEHOLDER_DOMAIN_RE = /@(?:[^@]*\.)?(example\.(?:com|org|net)|localhost)$|\.(?:test|invalid|example|localhost)$/i;

export function isPlaceholderEmail(email: string): boolean {
  return PLACEHOLDER_DOMAIN_RE.test(email.trim().toLowerCase());
}
export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email);
}

function readCell(cell: ExcelJS.Cell): RawCell {
  const v = cell.value as unknown;
  if (v === null || v === undefined) return { value: null, formula: false, error: false };
  if (typeof v === "string") return { value: v, formula: false, error: false };
  if (typeof v === "number" || typeof v === "boolean") return { value: v, formula: false, error: false };
  if (v instanceof Date) return { value: v, formula: false, error: false };
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) {
      return { value: (o.richText as { text: string }[]).map((r) => r.text).join(""), formula: false, error: false };
    }
    if ("formula" in o || "sharedFormula" in o) {
      const result = o.result as unknown;
      if (result && typeof result === "object" && "error" in (result as object)) return { value: null, formula: true, error: true };
      return { value: (result as Raw) ?? null, formula: true, error: false };
    }
    if ("hyperlink" in o) {
      const text = o.text as unknown;
      if (typeof text === "string") return { value: text, formula: false, error: false };
      if (text && typeof text === "object" && Array.isArray((text as { richText?: unknown }).richText)) {
        return { value: ((text as { richText: { text: string }[] }).richText).map((r) => r.text).join(""), formula: false, error: false };
      }
      return { value: String(o.hyperlink ?? ""), formula: false, error: false };
    }
    if ("error" in o) return { value: null, formula: false, error: true };
  }
  return { value: String(v), formula: false, error: false };
}

function normHeader(h: Raw): string {
  return String(h ?? "").trim().toLowerCase().replace(/\s+/g, "_");
}

function cleanText(v: Raw): string {
  if (v === null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  // collapse whitespace and strip control characters (prevents header/subject injection)
  return String(v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

function isoFromDate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function parseIsoDate(s: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return s;
}

function excelSerialToIso(n: number): string | null {
  if (!Number.isInteger(n) || n < 20000 || n > 80000) return null; // ~1954 … ~2119
  const ms = Date.UTC(1899, 11, 30) + n * 86_400_000;
  return isoFromDate(new Date(ms));
}

interface SheetRows {
  name: string;
  headerMap: Map<string, number>;
  rows: { rowNumber: number; cells: Map<string, RawCell> }[];
}

function readSheet(
  ws: ExcelJS.Worksheet,
  sheetLabel: string,
  required: readonly string[],
  issues: WorkbookIssue[],
): SheetRows | null {
  const headerRow = ws.getRow(1);
  const headerMap = new Map<string, number>();
  const seen = new Set<string>();
  headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
    const h = normHeader(readCell(cell).value);
    if (!h) return;
    if (seen.has(h)) {
      issues.push({ severity: "error", sheet: sheetLabel, row: 1, field: h, problem: `Column "${h}" appears more than once.`, suggestion: "Keep a single column with this header." });
      return;
    }
    seen.add(h);
    headerMap.set(h, col);
  });
  let ok = true;
  for (const col of required) {
    if (!headerMap.has(col)) {
      ok = false;
      issues.push({ severity: "error", sheet: sheetLabel, row: 1, field: col, problem: `Required column "${col}" is missing.`, suggestion: `Add a "${col}" column header in row 1, exactly as in the template.` });
    }
  }
  for (const h of headerMap.keys()) {
    if (!required.includes(h)) {
      issues.push({ severity: "warning", sheet: sheetLabel, row: 1, field: h, problem: `Unexpected column "${h}" will be ignored.`, suggestion: "Remove it, or ignore this warning if it is intentional." });
    }
  }
  if (!ok) return null;

  const rows: SheetRows["rows"] = [];
  const blankRows: number[] = [];
  const last = ws.actualRowCount > 0 ? ws.rowCount : 1;
  for (let r = 2; r <= last; r++) {
    const row = ws.getRow(r);
    const cells = new Map<string, RawCell>();
    let any = false;
    for (const [h, col] of headerMap) {
      const rc = readCell(row.getCell(col));
      if (rc.value !== null && !(typeof rc.value === "string" && rc.value.trim() === "")) any = true;
      if (rc.error) any = true;
      cells.set(h, rc);
    }
    if (!any) {
      blankRows.push(r);
      continue;
    }
    rows.push({ rowNumber: r, cells });
  }
  // Blank rows in the middle of data are reported (never silently dropped).
  const lastData = rows.length ? rows[rows.length - 1].rowNumber : 1;
  const innerBlank = blankRows.filter((r) => r < lastData);
  if (innerBlank.length) {
    issues.push({ severity: "warning", sheet: sheetLabel, row: innerBlank[0], field: null, problem: `Blank row(s) ignored: ${innerBlank.slice(0, 10).join(", ")}${innerBlank.length > 10 ? "…" : ""}.`, suggestion: "Delete empty rows between data rows." });
  }
  return { name: ws.name, headerMap, rows };
}

function findSheet(wb: ExcelJS.Workbook, expected: string, issues: WorkbookIssue[]): ExcelJS.Worksheet | null {
  const exact = wb.worksheets.find((w) => w.name === expected);
  if (exact) return exact;
  const loose = wb.worksheets.find((w) => w.name.trim().toLowerCase() === expected.toLowerCase());
  if (loose) {
    issues.push({ severity: "warning", sheet: loose.name, row: null, field: null, problem: `Sheet "${loose.name}" was matched to the expected name "${expected}".`, suggestion: `Rename the sheet to exactly "${expected}".` });
    return loose;
  }
  const names = wb.worksheets.map((w) => `"${w.name}"`).join(", ") || "none";
  issues.push({ severity: "error", sheet: expected, row: null, field: null, problem: `Required sheet "${expected}" is missing (sheets found: ${names}).`, suggestion: `Add a sheet named "${expected}" using the template layout.` });
  return null;
}

export async function parseAndValidateWorkbook(
  buffer: ArrayBuffer | Buffer,
  opts: { today?: string } = {},
): Promise<WorkbookValidationResult> {
  const issues: WorkbookIssue[] = [];
  const result = (sheetsFound: string[], counts = { creators: 0, invitations: 0 }, data: WorkbookValidationResult["data"] = null): WorkbookValidationResult => {
    const errors = issues.filter((i) => i.severity === "error");
    const warnings = issues.filter((i) => i.severity === "warning");
    return { valid: errors.length === 0 && data !== null, errors, warnings, data: errors.length === 0 ? data : null, sheetsFound, rowCounts: counts };
  };

  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    issues.push({ severity: "error", sheet: "File", row: null, field: null, problem: "The file is not an .xlsx workbook.", suggestion: "Upload the Excel template saved as .xlsx (not .xls, .csv or .numbers)." });
    return result([]);
  }
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  } catch {
    issues.push({ severity: "error", sheet: "File", row: null, field: null, problem: "The workbook could not be read (corrupt or password-protected).", suggestion: "Re-save the file from Excel as .xlsx and upload again." });
    return result([]);
  }
  const sheetsFound = wb.worksheets.map((w) => w.name);
  const wsC = findSheet(wb, SHEET_CREATORS, issues);
  const wsI = findSheet(wb, SHEET_INVITATIONS, issues);
  const sC = wsC ? readSheet(wsC, SHEET_CREATORS, CREATOR_COLUMNS, issues) : null;
  const sI = wsI ? readSheet(wsI, SHEET_INVITATIONS, INVITATION_COLUMNS, issues) : null;
  const counts = { creators: sC?.rows.length ?? 0, invitations: sI?.rows.length ?? 0 };
  if (!sC || !sI) return result(sheetsFound, counts);

  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const err = (sheet: string, row: number, field: string, problem: string, suggestion: string) =>
    issues.push({ severity: "error", sheet, row, field, problem, suggestion });
  const warn = (sheet: string, row: number, field: string | null, problem: string, suggestion: string) =>
    issues.push({ severity: "warning", sheet, row, field, problem, suggestion });

  const noteFormula = (sheet: string, row: number, field: string, c: RawCell) => {
    if (c.error) err(sheet, row, field, "Cell contains an Excel error value.", "Replace the formula error with a plain value.");
    else if (c.formula) warn(sheet, row, field, "Cell contains a formula; its saved result was used (formulas are never executed).", "Paste the value instead of a formula.");
  };

  // ---------------- Creators ----------------
  const creators: CreatorRow[] = [];
  const creatorByCode = new Map<string, CreatorRow>();
  const emailsSeen = new Map<string, number>();
  if (sC.rows.length === 0) {
    issues.push({ severity: "error", sheet: SHEET_CREATORS, row: null, field: null, problem: "The Creators sheet has no data rows.", suggestion: "Add at least one creator below the header row." });
  }
  for (const { rowNumber: r, cells } of sC.rows) {
    let rowOk = true;
    for (const [f, c] of cells) noteFormula(SHEET_CREATORS, r, f, c);
    const code = cleanText(cells.get("creator_id")!.value);
    const name = cleanText(cells.get("name")!.value);
    const email = cleanText(cells.get("email")!.value).toLowerCase();
    const niche = cleanText(cells.get("niche")!.value);
    const stdRaw = cells.get("standard_fee")!.value;
    const maxRaw = cells.get("max_fee")!.value;

    if (!code) { rowOk = false; err(SHEET_CREATORS, r, "creator_id", "Creator ID is empty.", "Give every creator a unique ID such as C001."); }
    else if (!ID_RE.test(code)) { rowOk = false; err(SHEET_CREATORS, r, "creator_id", `Creator ID "${code}" has unsupported characters.`, "Use letters, digits, '-', '_' or '.' only (max 40)."); }
    else if (creatorByCode.has(code)) { rowOk = false; err(SHEET_CREATORS, r, "creator_id", `Duplicate creator ID "${code}" (first seen in row ${creatorByCode.get(code)!.rowNumber}).`, "Each creator ID must appear once; merge or renumber the duplicate."); }
    if (!name) { rowOk = false; err(SHEET_CREATORS, r, "name", "Creator name is missing.", "Enter the creator's name."); }
    if (!email) { rowOk = false; err(SHEET_CREATORS, r, "email", "Creator has no email address.", "Add the creator's email; creators are reachable by email only."); }
    else if (!isValidEmail(email)) { rowOk = false; err(SHEET_CREATORS, r, "email", `"${email}" is not a valid email address.`, "Correct the address (e.g. name@domain.com)."); }
    else {
      if (emailsSeen.has(email)) warn(SHEET_CREATORS, r, "email", `Email also used by the creator in row ${emailsSeen.get(email)}.`, "Check whether this is the same person listed twice.");
      else emailsSeen.set(email, r);
      if (isPlaceholderEmail(email)) warn(SHEET_CREATORS, r, "email", `"${email}" is a placeholder address.`, "Fine for demo mode; live mode will refuse to send to it.");
    }
    if (!niche) warn(SHEET_CREATORS, r, "niche", "Niche is empty.", "Add the creator's content niche (used to personalise the invitation).");

    const parseFee = (raw: Raw, field: "standard_fee" | "max_fee"): number | null => {
      if (raw === null || (typeof raw === "string" && raw.trim() === "")) { err(SHEET_CREATORS, r, field, `${field} is empty.`, "Enter the fee as a number (e.g. 10000)."); return null; }
      const n = toNumber(raw);
      if (n === null) { err(SHEET_CREATORS, r, field, `${field} "${String(raw)}" is not a number.`, "Enter digits only, without currency symbols or text."); return null; }
      if (n < 0) { err(SHEET_CREATORS, r, field, `${field} cannot be negative.`, "Enter a fee of 0 or more."); return null; }
      if (Math.round(n * 100) !== n * 100) { err(SHEET_CREATORS, r, field, `${field} has more than two decimal places.`, "Round the fee to at most 2 decimals."); return null; }
      if (n > 100_000_000) { err(SHEET_CREATORS, r, field, `${field} looks implausibly large.`, "Check the value."); return null; }
      if (typeof raw === "string") warn(SHEET_CREATORS, r, field, `${field} was stored as text "${raw}" and read as ${n}.`, "Store fees as numbers.");
      return n;
    };
    const standardFee = parseFee(stdRaw, "standard_fee");
    const maxFee = parseFee(maxRaw, "max_fee");
    if (standardFee === null || maxFee === null) rowOk = false;
    else if (maxFee < standardFee) { rowOk = false; err(SHEET_CREATORS, r, "max_fee", `Maximum fee ${maxFee} is below the standard fee ${standardFee}.`, "The approved maximum must be at least the standard fee."); }

    if (rowOk && code) {
      const row: CreatorRow = { rowNumber: r, creatorCode: code, name, email, niche: niche || null, standardFee: standardFee!, maxFee: maxFee! };
      creators.push(row);
      creatorByCode.set(code, row);
    } else if (code && !creatorByCode.has(code)) {
      // remember the ID so invitations to it are not double-reported as "unknown creator"
      creatorByCode.set(code, { rowNumber: r, creatorCode: code, name, email, niche: null, standardFee: 0, maxFee: 0 });
    }
  }

  // ---------------- Invitations ----------------
  const invitations: InvitationRow[] = [];
  const inviteSeen = new Map<string, number>();
  const pairSeen = new Map<string, number>();
  const referenced = new Set<string>();
  if (sI.rows.length === 0) {
    issues.push({ severity: "error", sheet: SHEET_INVITATIONS, row: null, field: null, problem: "The Invitations sheet has no data rows.", suggestion: "Add at least one invitation below the header row." });
  }
  if (sI.rows.length > MAX_INVITATIONS) {
    issues.push({ severity: "error", sheet: SHEET_INVITATIONS, row: null, field: null, problem: `Too many invitations (${sI.rows.length}); the limit per upload is ${MAX_INVITATIONS}.`, suggestion: "Split the campaign into smaller workbooks." });
  }
  for (const { rowNumber: r, cells } of sI.rows) {
    let rowOk = true;
    for (const [f, c] of cells) noteFormula(SHEET_INVITATIONS, r, f, c);
    const inviteCode = cleanText(cells.get("invite_id")!.value);
    const creatorCode = cleanText(cells.get("creator_id")!.value);
    const campaign = cleanText(cells.get("campaign")!.value);
    const deliverables = cleanText(cells.get("deliverables")!.value);
    const deadlineRaw = cells.get("post_deadline")!.value;
    const managerEmail = cleanText(cells.get("manager_email")!.value).toLowerCase();

    if (!inviteCode) { rowOk = false; err(SHEET_INVITATIONS, r, "invite_id", "Invitation ID is empty.", "Give every invitation a unique ID such as INV-001."); }
    else if (!ID_RE.test(inviteCode)) { rowOk = false; err(SHEET_INVITATIONS, r, "invite_id", `Invitation ID "${inviteCode}" has unsupported characters.`, "Use letters, digits, '-', '_' or '.' only (max 40)."); }
    else if (inviteSeen.has(inviteCode)) { rowOk = false; err(SHEET_INVITATIONS, r, "invite_id", `Duplicate invitation ID "${inviteCode}" (first seen in row ${inviteSeen.get(inviteCode)}).`, "Each invitation ID must be unique."); }
    else inviteSeen.set(inviteCode, r);

    if (!creatorCode) { rowOk = false; err(SHEET_INVITATIONS, r, "creator_id", "Creator ID is empty.", "Enter the creator_id of a creator on the Creators sheet."); }
    else if (!creatorByCode.has(creatorCode)) { rowOk = false; err(SHEET_INVITATIONS, r, "creator_id", `Creator "${creatorCode}" is not on the Creators sheet.`, "Add the creator to the Creators sheet or correct the ID."); }
    else referenced.add(creatorCode);

    if (!campaign) { rowOk = false; err(SHEET_INVITATIONS, r, "campaign", "Campaign name is missing.", "Enter the campaign (and product) name."); }
    else if (campaign.length > 200) { rowOk = false; err(SHEET_INVITATIONS, r, "campaign", "Campaign name is longer than 200 characters.", "Shorten the campaign name."); }
    if (!deliverables) { rowOk = false; err(SHEET_INVITATIONS, r, "deliverables", "Deliverables are missing.", "Describe what the creator must post, e.g. 1 Reel and 2 Stories."); }
    else if (deliverables.length > 500) { rowOk = false; err(SHEET_INVITATIONS, r, "deliverables", "Deliverables text is longer than 500 characters.", "Shorten the deliverables description."); }

    let postDeadline: string | null = null;
    if (deadlineRaw === null || (typeof deadlineRaw === "string" && !deadlineRaw.trim())) {
      rowOk = false; err(SHEET_INVITATIONS, r, "post_deadline", "Posting deadline is empty.", "Enter the date as YYYY-MM-DD (e.g. 2026-12-15).");
    } else if (deadlineRaw instanceof Date) {
      postDeadline = isoFromDate(deadlineRaw);
    } else if (typeof deadlineRaw === "number") {
      postDeadline = excelSerialToIso(deadlineRaw);
      if (postDeadline) warn(SHEET_INVITATIONS, r, "post_deadline", `Deadline stored as a serial number; read as ${postDeadline}.`, "Format the cell as a date or type YYYY-MM-DD.");
      else { rowOk = false; err(SHEET_INVITATIONS, r, "post_deadline", `"${deadlineRaw}" is not a valid date.`, "Enter the date as YYYY-MM-DD."); }
    } else {
      postDeadline = parseIsoDate(String(deadlineRaw).trim());
      if (!postDeadline) { rowOk = false; err(SHEET_INVITATIONS, r, "post_deadline", `Malformed date "${String(deadlineRaw)}".`, "Use the YYYY-MM-DD format (e.g. 2026-12-15) to avoid day/month ambiguity."); }
    }
    if (postDeadline && postDeadline < today) {
      warn(SHEET_INVITATIONS, r, "post_deadline", `Posting deadline ${postDeadline} is in the past.`, "Check the date before launching.");
    }

    if (!managerEmail) { rowOk = false; err(SHEET_INVITATIONS, r, "manager_email", "Invitation has no manager email.", "Add the brand manager's email to report to."); }
    else if (!isValidEmail(managerEmail)) { rowOk = false; err(SHEET_INVITATIONS, r, "manager_email", `"${managerEmail}" is not a valid email address.`, "Correct the manager's address."); }
    else if (isPlaceholderEmail(managerEmail)) warn(SHEET_INVITATIONS, r, "manager_email", `"${managerEmail}" is a placeholder address.`, "Fine for demo mode; live mode will refuse to send to it.");

    if (creatorCode && campaign) {
      const key = `${creatorCode}\u0000${campaign.toLowerCase()}`;
      if (pairSeen.has(key)) { rowOk = false; err(SHEET_INVITATIONS, r, "creator_id", `Duplicate invitation: creator "${creatorCode}" is already invited to "${campaign}" in row ${pairSeen.get(key)}.`, "Remove the duplicate so the creator is contacted once."); }
      else pairSeen.set(key, r);
    }

    if (rowOk) invitations.push({ rowNumber: r, inviteCode, creatorCode, campaign, deliverables, postDeadline: postDeadline!, managerEmail });
  }

  for (const c of creators) {
    if (!referenced.has(c.creatorCode)) warn(SHEET_CREATORS, c.rowNumber, "creator_id", `Creator "${c.creatorCode}" has no invitation in this workbook.`, "No email will be sent to this creator.");
  }

  return result(sheetsFound, counts, { creators: creators.filter((c) => referenced.has(c.creatorCode)), invitations });
}
