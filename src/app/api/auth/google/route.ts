import { authUrl, oauthConfigured } from "@/lib/googleAuth";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Starts "Connect Gmail": sends the browser to Google's consent screen. */
export async function GET(req: Request) {
  if (!oauthConfigured()) return json({ ok: false, message: "Google sign-in is not set up. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET." }, 503);
  const url = new URL(req.url);
  const state = crypto.randomUUID();
  const res = new Response(null, { status: 302, headers: { Location: authUrl(url.origin, state) } });
  res.headers.append("Set-Cookie", `g_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  return res;
}
