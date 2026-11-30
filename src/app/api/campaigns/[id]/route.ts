import { view } from "@/lib/engine";
import { json, preflight } from "@/lib/http";

export const maxDuration = 30;
export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const v = await view(id);
    if (!v) return json({ ok: false, message: "Campaign not found" }, 404);
    return json({ ok: true, ...v });
  } catch (e) {
    return json({ ok: false, message: "Something went wrong on our side.", detail: (e as Error).message }, 500);
  }
}
