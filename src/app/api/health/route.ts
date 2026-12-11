import { json, preflight } from "@/lib/http";
import { storeKind } from "@/lib/store";
import { gmailStatus, oauthConfigured } from "@/lib/googleAuth";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

export async function GET() {
  return json({
    ok: true,
    app: "Glowleaf creator outreach",
    storage: storeKind(),
    reader: process.env.GEMINI_API_KEY ? "gemini + rules" : "rules",
    delivery: process.env.DELIVERY || "outbox",
    gmail_inbox: !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD),
    google_oauth: oauthConfigured() ? ((await gmailStatus()).connected ? "connected" : "ready to connect") : "not configured",
  });
}
