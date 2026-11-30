import { findRunForInvite, handleReply, view } from "@/lib/engine";
import { json, preflight } from "@/lib/http";

export const maxDuration = 30;
export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/**
 * Email reply webhook. Body: { from, subject, text, run_id? }.
 * The invitation is found from the [INV-xxx] tag at the start of the subject, which every email we send carries.
 */
export async function POST(req: Request) {
  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, message: "Send JSON: { from, subject, text }" }, 400);
  }
  const subject = String(b.subject ?? "");
  const tag = /\[(INV-[A-Za-z0-9_-]+)\]/i.exec(subject);
  if (!tag) return json({ ok: false, message: "No [INV-xxx] tag in the subject, so we can't tell which invitation this answers." }, 422);
  const from = String(b.from ?? "");
  const runId = String(b.run_id ?? "") || (await findRunForInvite(tag[1], from));
  if (!runId) return json({ ok: false, message: `No campaign found for ${tag[1]}${from ? ` from ${from}` : ""}` }, 404);
  const r = await handleReply(runId, tag[1], String(b.text ?? b.body ?? ""));
  if (!r.ok) return json({ ok: false, message: r.error }, 400);
  const v = await view(runId, { settle: false });
  return json({ ok: true, run_id: runId, invitation: v?.invitations.find((i) => i.invite_id === r.invite!.invite_id), campaign_status: v?.status });
}
