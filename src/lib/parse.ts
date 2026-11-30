import ExcelJS from "exceljs";
import type { Creator, Invitation, Roster } from "./types";

export interface ParseResult {
  roster: Roster | null;
  errors: string[];
  /** manager emails we could still read from the file (so we can tell her what is wrong) */
  managerEmails: string[];
}

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
export const isEmail = (s: string) => EMAIL.test(s.trim());

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("text" in o && typeof o.text === "string") return o.text.replace(/^mailto:/i, "").trim(); // hyperlink cell
    if ("richText" in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join("").trim();
    if ("result" in o) return cellText(o.result as ExcelJS.CellValue); // formula cell
    if ("hyperlink" in o && typeof o.hyperlink === "string") return o.hyperlink.replace(/^mailto:/i, "");
    if ("error" in o) return "";
    return String(v);
  }
  return String(v).trim();
}

function readSheet(ws: ExcelJS.Worksheet): { headers: string[]; rows: Record<string, string>[] } {
  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = cellText(cell.value).toLowerCase().replace(/[\s-]+/g, "_");
  });
  const rows: Record<string, string>[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rec: Record<string, string> = {};
    let any = false;
    headers.forEach((h, col) => {
      if (!h) return;
      const t = cellText(row.getCell(col).value);
      if (t) any = true;
      rec[h] = t;
    });
    if (any) {
      rec.__row = String(r);
      rows.push(rec);
    }
  }
  return { headers, rows };
}

function parseMoney(s: string): number | null {
  const cleaned = s.replace(/[₹,\s]|rs\.?|inr/gi, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const CREATOR_COLS = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const INVITE_COLS = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

export async function parseWorkbook(buf: Buffer | ArrayBuffer | Uint8Array): Promise<ParseResult> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as ArrayBuffer);
  } catch {
    return { roster: null, errors: ["The file could not be opened. Please upload the Glowleaf Excel template (.xlsx)."], managerEmails: [] };
  }
  const find = (name: string) => wb.worksheets.find((w) => w.name.trim().toLowerCase() === name);
  const cs = find("creators");
  const is = find("invitations");
  const errors: string[] = [];
  if (!cs) errors.push('The "Creators" sheet is missing from the file.');
  if (!is) errors.push('The "Invitations" sheet is missing from the file.');
  if (!cs || !is) {
    // still try to find manager emails if the Invitations sheet is there
    const emails = is ? [...new Set(readSheet(is).rows.map((r) => (r.manager_email ?? "").trim()).filter(isEmail))] : [];
    return { roster: null, errors, managerEmails: emails };
  }

  const c = readSheet(cs);
  const i = readSheet(is);
  const missingC = CREATOR_COLS.filter((h) => !c.headers.includes(h));
  const missingI = INVITE_COLS.filter((h) => !i.headers.includes(h));
  if (missingC.length) errors.push(`The "Creators" sheet is missing column(s): ${missingC.join(", ")}.`);
  if (missingI.length) errors.push(`The "Invitations" sheet is missing column(s): ${missingI.join(", ")}.`);

  const managerEmails = [...new Set(i.rows.map((r) => (r.manager_email ?? "").trim()).filter(isEmail))];
  if (missingC.length || missingI.length) return { roster: null, errors, managerEmails };

  if (!c.rows.length) errors.push('The "Creators" sheet has no creators in it.');
  if (!i.rows.length) errors.push('The "Invitations" sheet has no invitations in it.');

  const creators: Creator[] = [];
  const seenCreators = new Set<string>();
  for (const r of c.rows) {
    const id = (r.creator_id ?? "").trim();
    const label = id || `row ${r.__row}`;
    if (!id) {
      errors.push(`Creators sheet, row ${r.__row}: the creator has no creator_id.`);
      continue;
    }
    if (seenCreators.has(id.toLowerCase())) errors.push(`Creators sheet: creator_id ${id} appears more than once.`);
    seenCreators.add(id.toLowerCase());
    const who = `Creator ${label}${r.name ? ` (${r.name})` : ""}`;
    const email = (r.email ?? "").trim();
    if (!email) errors.push(`${who} has no email address.`);
    else if (!isEmail(email)) errors.push(`${who} has an invalid email address: "${email}".`);
    if (!(r.name ?? "").trim()) errors.push(`Creator ${label} has no name.`);
    const std = parseMoney(r.standard_fee ?? "");
    const max = parseMoney(r.max_fee ?? "");
    if (std === null || std <= 0) errors.push(`${who} has a missing or invalid standard_fee: "${r.standard_fee ?? ""}".`);
    if (max === null || max <= 0) errors.push(`${who} has a missing or invalid max_fee: "${r.max_fee ?? ""}".`);
    if (std !== null && max !== null && max < std) errors.push(`${who}: max_fee (${max}) is lower than standard_fee (${std}).`);
    creators.push({ creator_id: id, name: (r.name ?? "").trim(), email, niche: (r.niche ?? "").trim(), standard_fee: std ?? 0, max_fee: max ?? 0 });
  }

  const invitations: Invitation[] = [];
  const seenInv = new Set<string>();
  for (const r of i.rows) {
    const id = (r.invite_id ?? "").trim();
    if (!id) {
      errors.push(`Invitations sheet, row ${r.__row}: the invitation has no invite_id.`);
      continue;
    }
    if (seenInv.has(id.toLowerCase())) errors.push(`Invitations sheet: invite_id ${id} appears more than once.`);
    seenInv.add(id.toLowerCase());
    const cid = (r.creator_id ?? "").trim();
    if (!cid) errors.push(`Invitation ${id} has no creator_id.`);
    else if (!seenCreators.has(cid.toLowerCase())) errors.push(`Invitation ${id} is for creator ${cid}, who is not on the Creators sheet.`);
    const mgr = (r.manager_email ?? "").trim();
    if (!mgr) errors.push(`Invitation ${id} has no manager email.`);
    else if (!isEmail(mgr)) errors.push(`Invitation ${id} has an invalid manager email: "${mgr}".`);
    if (!(r.campaign ?? "").trim()) errors.push(`Invitation ${id} has no campaign name.`);
    invitations.push({
      invite_id: id,
      creator_id: cid,
      campaign: (r.campaign ?? "").trim(),
      deliverables: (r.deliverables ?? "").trim(),
      post_deadline: (r.post_deadline ?? "").trim(),
      manager_email: mgr,
    });
  }

  if (errors.length) return { roster: null, errors, managerEmails };
  // match creator ids case-insensitively but use the roster's spelling
  const byId = new Map(creators.map((x) => [x.creator_id.toLowerCase(), x.creator_id]));
  for (const inv of invitations) inv.creator_id = byId.get(inv.creator_id.toLowerCase()) ?? inv.creator_id;
  return { roster: { creators, invitations }, errors: [], managerEmails };
}

/** JSON input is turned into the same two-sheet workbook so it goes through exactly the same checks. */
export async function rosterToBuffer(r: { creators?: unknown; invitations?: unknown }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, cols: string[], rows: unknown) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(cols);
    for (const row of Array.isArray(rows) ? rows : []) {
      const o = (row ?? {}) as Record<string, unknown>;
      ws.addRow(cols.map((c) => (o[c] === undefined || o[c] === null ? null : (o[c] as ExcelJS.CellValue))));
    }
  };
  sheet("Creators", CREATOR_COLS, r.creators);
  sheet("Invitations", INVITE_COLS, r.invitations);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
