export type IssueSeverity = "error" | "warning";

export interface WorkbookIssue {
  severity: IssueSeverity;
  sheet: string;
  /** 1-based Excel row number; null for file- or sheet-level issues. */
  row: number | null;
  field: string | null;
  problem: string;
  suggestion: string;
}

export interface CreatorRow {
  rowNumber: number;
  creatorCode: string;
  name: string;
  email: string;
  niche: string | null;
  standardFee: number;
  maxFee: number;
}

export interface InvitationRow {
  rowNumber: number;
  inviteCode: string;
  creatorCode: string;
  campaign: string;
  deliverables: string;
  /** ISO date YYYY-MM-DD */
  postDeadline: string;
  managerEmail: string;
}

export interface ParsedWorkbook {
  creators: CreatorRow[];
  invitations: InvitationRow[];
}

export interface WorkbookValidationResult {
  valid: boolean;
  errors: WorkbookIssue[];
  warnings: WorkbookIssue[];
  /** Present only when valid — an invalid workbook never yields usable rows. */
  data: ParsedWorkbook | null;
  sheetsFound: string[];
  rowCounts: { creators: number; invitations: number };
}

export const CREATOR_COLUMNS = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"] as const;
export const INVITATION_COLUMNS = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"] as const;
export const SHEET_CREATORS = "Creators";
export const SHEET_INVITATIONS = "Invitations";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_INVITATIONS = 500;
