import { getMeta, view } from "@/lib/engine";
import { json, preflight } from "@/lib/http";
import { playSimulation } from "@/lib/simulate";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Demo: let stand-in creators answer every open invitation, then run the clock out. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getMeta(id);
  if (!meta) return json({ ok: false, message: "Campaign not found" }, 404);
  if (meta.rejected) return json({ ok: false, message: "This file was rejected; there is nothing to simulate." }, 400);
  try {
    await playSimulation(id);
    return json({ ok: true, ...(await view(id, { settle: false })) });
  } catch (e) {
    return json({ ok: false, message: "Something went wrong on our side.", detail: (e as Error).message }, 500);
  }
}
