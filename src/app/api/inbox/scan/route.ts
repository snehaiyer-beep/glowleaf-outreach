import { inboxConfigured, scanInbox } from "@/lib/gmail";
import { json, preflight } from "@/lib/http";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** GET: is the Gmail inbox connected? POST: read new replies from it now. */
export async function GET() {
  return json({ ok: true, configured: await inboxConfigured() });
}

export async function POST() {
  const r = await scanInbox();
  return json(r, r.ok || !r.configured ? 200 : 502);
}
