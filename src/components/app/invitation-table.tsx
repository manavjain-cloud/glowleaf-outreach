"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDownUp, AlertCircle, Search } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { StatusBadge } from "./status-badge";
import { fmtDate, fmtDateTime, fmtFee } from "@/lib/utils";
import type { InvitationStatus } from "@/server/domain/types";

export interface InvitationRowView {
  id: string;
  inviteCode: string;
  creatorName: string;
  creatorEmail: string;
  campaign: string;
  offeredFee: number;
  standardFee: number;
  currentFee: number | null;
  agreedFee: number | null;
  status: InvitationStatus;
  lastActivity: string;
  postDeadline: string;
  hasError: boolean;
}

type SortKey = "inviteCode" | "creatorName" | "standardFee" | "currentFee" | "status" | "lastActivity" | "postDeadline";
const FILTERS: Record<string, (s: InvitationStatus) => boolean> = {
  all: () => true,
  active: (s) => !["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"].includes(s),
  CONFIRMED: (s) => s === "CONFIRMED",
  DECLINED: (s) => s === "DECLINED",
  NO_RESPONSE: (s) => s === "NO_RESPONSE",
  ESCALATED: (s) => s === "ESCALATED" || s === "ESCALATION_PENDING",
};

export function InvitationTable({ rows, currency, tz }: { rows: InvitationRowView[]; currency: string | null; tz: string }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "inviteCode", dir: 1 });
  const view = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => FILTERS[filter](r.status))
      .filter((r) => !needle || [r.inviteCode, r.creatorName, r.creatorEmail, r.campaign].some((v) => v.toLowerCase().includes(needle)))
      .sort((a, b) => {
        const av = a[sort.key] ?? -1, bv = b[sort.key] ?? -1;
        return (av < bv ? -1 : av > bv ? 1 : 0) * sort.dir;
      });
  }, [rows, q, filter, sort]);
  const head = (key: SortKey, label: string, right = false) => (
    <Th className={right ? "text-right" : ""}>
      <button type="button" className="inline-flex items-center gap-1 hover:text-fg" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}>
        {label} <ArrowDownUp className={`h-3 w-3 ${sort.key === key ? "text-accent" : "opacity-40"}`} />
      </button>
    </Th>
  );
  return (
    <div>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search invite, creator, email, campaign" className="pl-9" aria-label="Search invitations" />
        </div>
        <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="sm:w-56" aria-label="Filter by status">
          <option value="all">All statuses</option>
          <option value="active">In progress</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="DECLINED">Declined</option>
          <option value="NO_RESPONSE">No response</option>
          <option value="ESCALATED">Escalated</option>
        </Select>
      </div>
      <Table>
        <thead>
          <tr>
            {head("inviteCode", "Invite")}
            {head("creatorName", "Creator")}
            <Th>Campaign</Th>
            {head("standardFee", "Offered", true)}
            {head("currentFee", "Current fee", true)}
            {head("status", "Status")}
            {head("lastActivity", "Last activity")}
            {head("postDeadline", "Deadline")}
            <Th className="text-right">Action</Th>
          </tr>
        </thead>
        <tbody>
          {view.map((r) => (
            <tr key={r.id} className="hover:bg-white/[0.02]" data-testid={`row-${r.inviteCode}`}>
              <Td className="font-mono text-xs">{r.inviteCode}</Td>
              <Td><div className="font-medium">{r.creatorName}</div><div className="text-xs text-muted">{r.creatorEmail}</div></Td>
              <Td className="text-muted">{r.campaign}</Td>
              <Td className="gl-num text-right">{fmtFee(r.standardFee, currency)}</Td>
              <Td className="gl-num text-right">{r.agreedFee !== null ? <span className="text-lime">{fmtFee(r.agreedFee, currency)}</span> : fmtFee(r.currentFee, currency)}</Td>
              <Td><span className="inline-flex items-center gap-1.5"><StatusBadge status={r.status} />{r.hasError && <AlertCircle className="h-4 w-4 text-danger" aria-label="Delivery problem" />}</span></Td>
              <Td className="whitespace-nowrap text-xs text-muted">{fmtDateTime(r.lastActivity, tz)}</Td>
              <Td className="gl-num whitespace-nowrap text-xs">{fmtDate(r.postDeadline)}</Td>
              <Td className="text-right"><Link className="gl-link text-xs font-bold uppercase tracking-[0.14em]" href={`/invitations/${r.id}`}>Open</Link></Td>
            </tr>
          ))}
          {view.length === 0 && <tr><Td colSpan={9} className="py-8 text-center text-muted">No invitations match.</Td></tr>}
        </tbody>
      </Table>
    </div>
  );
}
