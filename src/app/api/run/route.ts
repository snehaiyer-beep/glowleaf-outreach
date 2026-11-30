import { handleReply, settle, view } from "@/lib/engine";
import { json, preflight, processUpload } from "@/lib/http";
import { NextResponse } from "next/server";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/**
 * One call, start to finish. Upload the file (+ optional `replies`), get the final result back.
 *   replies = {"INV-001": ["Can you do 12000?"], "INV-002": "No thanks", "INV-003": []}   (JSON string in a form field, or an object in a JSON body)
 * Without `replies`, stand-in creators answer (simulate defaults to true here).
 * With `replies`, an invitation with an empty list stays silent: one reminder, then NO_RESPONSE.
 */
export async function POST(req: Request) {
  try {
    const out = await processUpload(req, { simulateDefault: true });
    if (out instanceof NextResponse) return out;
    const { meta, up } = out;
    if (up.fields.replies) {
      let replies: Record<string, string | string[] | null>;
      try {
        replies = JSON.parse(up.fields.replies);
      } catch {
        return json({ ok: false, run_id: meta.id, message: '"replies" must be JSON like {"INV-001":["yes"]}' }, 400);
      }
      await Promise.all(
        Object.entries(replies).map(async ([inv, r]) => {
          const list = r === null || r === undefined ? [] : Array.isArray(r) ? r : [r];
          for (const m of list) await handleReply(meta.id, inv, String(m));
        }),
      );
      await settle(meta.id, "reminder");
      await settle(meta.id, "final");
    }
    return json({ ok: true, ...(await view(meta.id, { settle: false })) }, 201);
  } catch (e) {
    return json({ ok: false, message: "Something went wrong on our side. Please try again.", detail: (e as Error).message }, 500);
  }
}
