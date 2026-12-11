import { disconnect, gmailStatus } from "@/lib/googleAuth";
import { json, preflight } from "@/lib/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

export async function GET() {
  return json({ ok: true, ...(await gmailStatus()) });
}

/** POST: disconnect the Gmail mailbox. */
export async function POST() {
  await disconnect();
  return json({ ok: true, ...(await gmailStatus()) });
}
