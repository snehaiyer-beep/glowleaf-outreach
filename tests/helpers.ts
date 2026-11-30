import ExcelJS from "exceljs";

export interface CreatorRow {
  creator_id?: string | null;
  name?: string | null;
  email?: string | null;
  niche?: string | null;
  standard_fee?: number | string | null;
  max_fee?: number | string | null;
}
export interface InviteRow {
  invite_id?: string | null;
  creator_id?: string | null;
  campaign?: string | null;
  deliverables?: string | null;
  post_deadline?: string | null;
  manager_email?: string | null;
}

export const creator = (n: number, o: CreatorRow = {}): CreatorRow => ({
  creator_id: `C${String(n).padStart(3, "0")}`,
  name: `Creator ${n}`,
  email: `creator${n}@example.com`,
  niche: "Skincare",
  standard_fee: 10000,
  max_fee: 14000,
  ...o,
});
export const invite = (n: number, o: InviteRow = {}): InviteRow => ({
  invite_id: `INV-${String(n).padStart(3, "0")}`,
  creator_id: `C${String(n).padStart(3, "0")}`,
  campaign: "Glow Serum Launch",
  deliverables: "1 Reel and 2 Stories",
  post_deadline: "2026-12-15",
  manager_email: "manager@example.com",
  ...o,
});

export async function workbook(creators: CreatorRow[] | null, invites: InviteRow[] | null, opts: { creatorsName?: string; omitColumn?: string } = {}) {
  const wb = new ExcelJS.Workbook();
  const put = (name: string, cols: string[], rows: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(name);
    const c = cols.filter((x) => x !== opts.omitColumn);
    ws.addRow(c);
    for (const r of rows) ws.addRow(c.map((k) => r[k] ?? null));
  };
  if (creators) put(opts.creatorsName ?? "Creators", ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"], creators as Record<string, unknown>[]);
  if (invites) put("Invitations", ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"], invites as Record<string, unknown>[]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
