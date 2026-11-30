import { getMeta } from "@/lib/engine";
import { json, preflight } from "@/lib/http";
import { listMail } from "@/lib/mailer";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!(await getMeta(id))) return json({ ok: false, message: "Campaign not found" }, 404);
  const emails = await listMail(id);
  return json({ ok: true, count: emails.length, emails });
}
