import { connectWithCode } from "@/lib/googleAuth";

export const dynamic = "force-dynamic";

/** Google sends the browser back here after consent. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => new Response(null, { status: 302, headers: { Location: `${url.origin}/?${q}` } });
  const err = url.searchParams.get("error");
  if (err) return back(`gmail=denied&reason=${encodeURIComponent(err)}`);
  const state = url.searchParams.get("state") || "";
  const cookie = /(?:^|;\s*)g_state=([^;]+)/.exec(req.headers.get("cookie") || "")?.[1];
  if (!state || state !== cookie) return back("gmail=error&reason=" + encodeURIComponent("The sign-in could not be verified. Please try again."));
  const code = url.searchParams.get("code");
  if (!code) return back("gmail=error&reason=missing_code");
  const r = await connectWithCode(code, url.origin);
  return r.ok ? back(`gmail=connected&as=${encodeURIComponent(r.email || "")}`) : back(`gmail=error&reason=${encodeURIComponent(r.error || "failed")}`);
}
