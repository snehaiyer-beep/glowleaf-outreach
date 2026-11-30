import { settle, view } from "@/lib/engine";
import { json, preflight } from "@/lib/http";

export const maxDuration = 30;
export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Move the clock on: stage = "reminder" (send the one reminder), "final" (give up on silent creators) or "auto" (next step). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let stage = "auto";
  try {
    const b = (await req.json()) as { stage?: string };
    if (b?.stage) stage = b.stage;
  } catch {
    /* no body is fine */
  }
  if (!["reminder", "final", "auto"].includes(stage)) return json({ ok: false, message: 'stage must be "reminder", "final" or "auto"' }, 400);
  try {
    const m = await settle(id, stage as "reminder" | "final" | "auto");
    if (!m) return json({ ok: false, message: "Campaign not found" }, 404);
    return json({ ok: true, ...(await view(id, { settle: false })) });
  } catch (e) {
    return json({ ok: false, message: "Something went wrong on our side.", detail: (e as Error).message }, 500);
  }
}
