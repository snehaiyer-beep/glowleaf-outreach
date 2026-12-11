import { NextResponse } from "next/server";
import { parseWorkbook, rosterToBuffer } from "./parse";
import { rejectRun, startRun, view } from "./engine";
import { playSimulation } from "./simulate";
import type { Roster } from "./types";

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,authorization",
};

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { ...CORS, "cache-control": "no-store" } });
export const preflight = () => new NextResponse(null, { status: 204, headers: CORS });

const MAX_BYTES = 5 * 1024 * 1024;

export interface Upload {
  buf: Buffer | null;
  roster: Roster | null;
  name: string;
  fields: Record<string, string>;
  error?: string;
}

/** Accepts the Excel file as multipart (any field name), a raw .xlsx body, or JSON {file_base64} / {creators, invitations}. */
export async function readUpload(req: Request): Promise<Upload> {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  const fields: Record<string, string> = {};
  const url = new URL(req.url);
  url.searchParams.forEach((v, k) => (fields[k] = v));
  try {
    if (ct.includes("multipart/form-data")) {
      const fd = await req.formData();
      let buf: Buffer | null = null;
      let name = "upload.xlsx";
      for (const [k, v] of fd.entries()) {
        if (typeof v === "string") fields[k] = v;
        else if (!buf) {
          buf = Buffer.from(await v.arrayBuffer());
          name = v.name || name;
        }
      }
      if (buf && buf.length > MAX_BYTES) return { buf: null, roster: null, name, fields, error: "The file is too large (limit 5 MB)." };
      return { buf, roster: null, name, fields, error: buf ? undefined : "No file was attached. Upload the Glowleaf Excel template (.xlsx)." };
    }
    if (ct.includes("application/json")) {
      const body = (await req.json()) as Record<string, unknown>;
      for (const [k, v] of Object.entries(body)) if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") fields[k] = String(v);
      if (typeof body.file_base64 === "string") return { buf: Buffer.from(body.file_base64, "base64"), roster: null, name: String(body.filename || "upload.xlsx"), fields };
      if (body.replies && typeof body.replies === "object") fields.replies = JSON.stringify(body.replies);
      if (Array.isArray(body.creators) && Array.isArray(body.invitations)) return { buf: await rosterToBuffer(body as unknown as Roster), roster: null, name: "json", fields };
      return { buf: null, roster: null, name: "", fields, error: "Send the Excel file (multipart field \"file\"), or JSON with file_base64." };
    }
    const ab = await req.arrayBuffer();
    if (!ab.byteLength) return { buf: null, roster: null, name: "", fields, error: "No file was attached. Upload the Glowleaf Excel template (.xlsx)." };
    if (ab.byteLength > MAX_BYTES) return { buf: null, roster: null, name: "", fields, error: "The file is too large (limit 5 MB)." };
    return { buf: Buffer.from(ab), roster: null, name: req.headers.get("x-filename") || "upload.xlsx", fields };
  } catch {
    return { buf: null, roster: null, name: "", fields, error: "The upload could not be read. Please send the .xlsx file again." };
  }
}

/** Shared by POST /api/campaigns and POST /api/run */
export async function processUpload(req: Request, opts: { simulateDefault: boolean }) {
  const up = await readUpload(req);
  const simulate = up.fields.simulate === undefined ? opts.simulateDefault : /^(1|true|yes|on)$/i.test(up.fields.simulate);
  const fail = async (errors: string[], managers: string[]) => {
    const meta = await rejectRun(errors, managers, up.name);
    const v = await view(meta.id, { settle: false });
    return json({ ok: false, message: "The file could not be used, so nothing was sent to any creator.", manager_notified: managers, ...v }, 400);
  };
  if (up.error) return fail([up.error], []);
  let roster = up.roster;
  let managers: string[] = [];
  if (!roster && up.buf) {
    const parsed = await parseWorkbook(up.buf);
    managers = parsed.managerEmails;
    if (parsed.errors.length || !parsed.roster) return fail(parsed.errors, managers);
    roster = parsed.roster;
  }
  if (!roster) return fail(["No roster was provided."], []);
  const te = (up.fields.test_email || "").trim();
  const test_email = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(te) ? te : undefined;
  const meta = await startRun(roster, { source: up.name, simulate, test_email });
  if (simulate) await playSimulation(meta.id);
  return { meta, up, simulate };
}
