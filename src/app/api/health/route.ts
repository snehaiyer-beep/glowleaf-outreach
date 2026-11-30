import { json, preflight } from "@/lib/http";
import { storeKind } from "@/lib/store";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

export async function GET() {
  return json({
    ok: true,
    app: "Glowleaf creator outreach",
    storage: storeKind(),
    reader: process.env.GEMINI_API_KEY ? "gemini + rules" : "rules",
    delivery: process.env.DELIVERY || "outbox",
  });
}
