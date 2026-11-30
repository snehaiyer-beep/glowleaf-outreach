import { handleReply, view } from "@/lib/engine";
import { json, preflight } from "@/lib/http";

export const maxDuration = 30;
export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** A creator replied. Body: { invite_id, message }. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, message: 'Send JSON like {"invite_id":"INV-001","message":"Yes, I\'m in"}.' }, 400);
  }
  const invite = String(body.invite_id ?? "").trim();
  const message = String(body.message ?? body.text ?? body.reply ?? "");
  if (!invite) return json({ ok: false, message: "invite_id is required" }, 400);
  if (!message.trim()) return json({ ok: false, message: "message is empty" }, 400);
  try {
    const r = await handleReply(id, invite, message);
    if (!r.ok) return json({ ok: false, message: r.error }, r.error === "Campaign not found" ? 404 : 400);
    const v = await view(id, { settle: false });
    return json({ ok: true, ignored: !!r.ignored, read_as: r.classification, invitation: v?.invitations.find((i) => i.invite_id === r.invite!.invite_id), campaign_status: v?.status, summary_lines: v?.summary_lines });
  } catch (e) {
    return json({ ok: false, message: "Something went wrong on our side.", detail: (e as Error).message }, 500);
  }
}
