import { view } from "@/lib/engine";
import { json, preflight, processUpload } from "@/lib/http";
import { NextResponse } from "next/server";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/**
 * Upload a roster. Multipart field "file" (the .xlsx template), or a raw .xlsx body, or JSON.
 * Optional `simulate=true`: stand-in creators reply right away (demo). Default false: replies come in
 * through POST /api/campaigns/:id/replies or POST /api/inbound.
 */
export async function POST(req: Request) {
  try {
    const out = await processUpload(req, { simulateDefault: false });
    if (out instanceof NextResponse) return out;
    const v = await view(out.meta.id);
    return json({ ok: true, ...v }, 201);
  } catch (e) {
    return json({ ok: false, message: "Something went wrong on our side. Please try again.", detail: (e as Error).message }, 500);
  }
}
