import { getStore } from "./store";

// Google OAuth for the Gmail mailbox the app sends from and reads replies from.
// Scopes: send mail, read mail, mark replies as read. One mailbox at a time: whoever connects last.

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.modify",
  "openid",
  "email",
].join(" ");

const KEY = "auth/google.json";
interface Stored { refresh_token: string; email: string; connected_at: string; broken?: string }
let cache: { token: string; exp: number } | null = null;

export const oauthConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export function redirectUri(origin: string) {
  return process.env.GOOGLE_REDIRECT_URI || `${origin}/api/auth/google/callback`;
}

export function authUrl(origin: string, state: string) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: GOOGLE_SCOPES,
    access_type: "offline",
    prompt: "consent", // always hand back a fresh refresh token
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenCall(body: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }),
    signal: AbortSignal.timeout(10000),
  });
  const j = (await r.json().catch(() => ({}))) as Record<string, string | number>;
  return { ok: r.ok, j };
}

export async function connectWithCode(code: string, origin: string): Promise<{ ok: boolean; email?: string; error?: string }> {
  const { ok, j } = await tokenCall({ code, grant_type: "authorization_code", redirect_uri: redirectUri(origin) });
  if (!ok || !j.access_token) return { ok: false, error: String(j.error_description || j.error || "Google refused the sign-in") };
  if (!j.refresh_token) return { ok: false, error: "Google did not return a refresh token. Remove Glowleaf from your Google account's third-party access and connect again." };
  const prof = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${j.access_token}` } })
    .then((r) => r.json() as Promise<{ emailAddress?: string }>)
    .catch(() => ({} as { emailAddress?: string }));
  const email = prof.emailAddress || "unknown";
  await getStore().put(KEY, { refresh_token: String(j.refresh_token), email, connected_at: new Date().toISOString() } satisfies Stored);
  cache = { token: String(j.access_token), exp: Date.now() + (Number(j.expires_in) || 3000) * 1000 - 60000 };
  return { ok: true, email };
}

export async function gmailStatus(): Promise<{ configured: boolean; connected: boolean; email?: string; needs_reconnect?: boolean; note?: string }> {
  const s = await getStore().get<Stored>(KEY).catch(() => null);
  if (!s) return { configured: oauthConfigured(), connected: false };
  return { configured: oauthConfigured(), connected: !s.broken, email: s.email, needs_reconnect: !!s.broken, note: s.broken };
}

/** A valid access token, or null if Gmail is not connected / the connection expired (the UI then says "Reconnect Gmail"). */
export async function accessToken(): Promise<string | null> {
  if (cache && cache.exp > Date.now()) return cache.token;
  if (!oauthConfigured()) return null;
  const s = await getStore().get<Stored>(KEY).catch(() => null);
  if (!s || s.broken) return null;
  const { ok, j } = await tokenCall({ refresh_token: s.refresh_token, grant_type: "refresh_token" });
  if (!ok || !j.access_token) {
    if (j.error === "invalid_grant") await getStore().put(KEY, { ...s, broken: "Google ended the connection (for example the 7-day limit of apps in testing mode). Reconnect Gmail." });
    return null;
  }
  cache = { token: String(j.access_token), exp: Date.now() + (Number(j.expires_in) || 3000) * 1000 - 60000 };
  return cache.token;
}

export async function disconnect() {
  cache = null;
  await getStore().put(KEY, { refresh_token: "", email: "", connected_at: "", broken: "Disconnected" } satisfies Stored);
}

// ---------- Gmail API ----------
const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function gmailSend(to: string, subject: string, text: string, from: string): Promise<{ ok: boolean; error?: string }> {
  const tok = await accessToken();
  if (!tok) return { ok: false, error: "Gmail is not connected" };
  const subj = /^[\x20-\x7e]*$/.test(subject) ? subject : `=?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`;
  const raw = [
    `From: Glowleaf Outreach <${from}>`,
    `To: ${to}`,
    `Subject: ${subj}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text).toString("base64").replace(/(.{76})/g, "$1\r\n"),
  ].join("\r\n");
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}`, "content-type": "application/json" },
    body: JSON.stringify({ raw: b64url(raw) }),
    signal: AbortSignal.timeout(10000),
  });
  if (r.ok) return { ok: true };
  return { ok: false, error: `Gmail ${r.status}` };
}

export async function gmailApi<T>(path: string, init?: RequestInit): Promise<T | null> {
  const tok = await accessToken();
  if (!tok) return null;
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${tok}`, "content-type": "application/json", ...(init?.headers || {}) },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Gmail ${r.status}`);
  return (await r.json()) as T;
}
