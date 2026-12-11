import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createHash } from "crypto";
import { getStore } from "./store";
import { findRunForInvite, handleReply } from "./engine";
import { accessToken, gmailApi, gmailStatus } from "./googleAuth";

// Gmail inbox connection through an app password (IMAP). No Google Cloud project and no OAuth token,
// so nothing expires after 7 days. Only mail from a creator on a roster, with our [INV-xxx] tag, is acted on.

export const appPasswordConfigured = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
export async function inboxConfigured(): Promise<boolean> {
  return appPasswordConfigured() || (await gmailStatus()).connected;
}

interface GPart { mimeType?: string; body?: { data?: string }; parts?: GPart[] }
function bodyText(p: GPart | undefined): string {
  if (!p) return "";
  if (p.mimeType === "text/plain" && p.body?.data) return Buffer.from(p.body.data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  for (const c of p.parts || []) {
    const t = bodyText(c);
    if (t) return t;
  }
  return "";
}

/** Reads unread replies through the Gmail API (Google OAuth connection). */
async function scanOAuth(out: ScanResult): Promise<ScanResult> {
  const list = await gmailApi<{ messages?: { id: string }[] }>(`messages?q=${encodeURIComponent("in:inbox is:unread newer_than:3d")}&maxResults=50`);
  if (!list) return { ...out, ok: false, errors: ["Gmail is not connected, or the connection expired. Reconnect Gmail."] };
  for (const m of list.messages || []) {
    out.checked++;
    try {
      const msg = await gmailApi<{ payload?: GPart & { headers?: { name: string; value: string }[] } }>(`messages/${m.id}?format=full`);
      const h = (n: string) => msg?.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value || "";
      const key = `inbox/${createHash("sha1").update(h("message-id") || m.id).digest("hex")}.json`;
      if (!(await getStore().putIfAbsent(key, { at: new Date().toISOString() }))) {
        out.already_seen++;
        continue;
      }
      const tag = /\[(INV-[A-Za-z0-9_-]+)\]/i.exec(h("subject"));
      const from = /<([^>]+)>/.exec(h("from"))?.[1] || h("from");
      const runId = tag ? await findRunForInvite(tag[1], from) : null;
      if (!tag || !runId) {
        out.ignored++; // not from a creator on a roster / not our invitation: left untouched
        continue;
      }
      const r = await handleReply(runId, tag[1], bodyText(msg?.payload));
      if (r.ok) {
        out.processed++;
        await gmailApi(`messages/${m.id}/modify`, { method: "POST", body: JSON.stringify({ removeLabelIds: ["UNREAD"] }) });
      } else out.errors.push(r.error || "reply not handled");
    } catch (e) {
      out.errors.push((e as Error).message.slice(0, 120));
    }
  }
  return out;
}

export interface ScanResult {
  ok: boolean;
  configured: boolean;
  checked: number;
  processed: number;
  ignored: number;
  already_seen: number;
  errors: string[];
}

export async function scanInbox(): Promise<ScanResult> {
  const out: ScanResult = { ok: true, configured: await inboxConfigured(), checked: 0, processed: 0, ignored: 0, already_seen: 0, errors: [] };
  if (!out.configured) return { ...out, ok: false, errors: ["Gmail is not connected. Use Connect Gmail."] };
  if ((await accessToken()) !== null) return scanOAuth(out);
  if (!appPasswordConfigured()) return { ...out, ok: false, errors: ["The Gmail connection expired. Reconnect Gmail."] };
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: process.env.GMAIL_USER!, pass: process.env.GMAIL_APP_PASSWORD! },
    logger: false,
  });
  client.on("error", () => {});
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const since = new Date(Date.now() - 3 * 24 * 3600 * 1000);
      const uids = (await client.search({ seen: false, since })) || [];
      for (const uid of uids.slice(-50)) {
        out.checked++;
        try {
          const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
          if (!msg || !msg.source) continue;
          const mail = await simpleParser(msg.source);
          const key = `inbox/${createHash("sha1").update(mail.messageId || `${uid}-${mail.date?.toISOString()}`).digest("hex")}.json`;
          if (!(await getStore().putIfAbsent(key, { at: new Date().toISOString() }))) {
            out.already_seen++;
            continue;
          }
          const subject = mail.subject || "";
          const tag = /\[(INV-[A-Za-z0-9_-]+)\]/i.exec(subject);
          const from = mail.from?.value?.[0]?.address || "";
          const runId = tag ? await findRunForInvite(tag[1], from) : null;
          if (!tag || !runId) {
            out.ignored++; // not a reply to one of our invitations, or not a creator on a roster: left untouched
            continue;
          }
          const r = await handleReply(runId, tag[1], mail.text || "");
          if (r.ok) {
            out.processed++;
            await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
          } else out.errors.push(r.error || "reply not handled");
        } catch (e) {
          out.errors.push((e as Error).message.slice(0, 120));
        }
      }
    } finally {
      lock.release();
    }
    await client.logout();
  } catch (e) {
    out.ok = false;
    out.errors.push(`Could not read the Gmail inbox: ${(e as Error).message.slice(0, 120)}`);
    try { await client.close(); } catch {}
  }
  return out;
}
