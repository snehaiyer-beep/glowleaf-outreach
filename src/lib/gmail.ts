import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createHash } from "crypto";
import { getStore } from "./store";
import { findRunForInvite, handleReply } from "./engine";

// Gmail inbox connection through an app password (IMAP). No Google Cloud project and no OAuth token,
// so nothing expires after 7 days. Only mail from a creator on a roster, with our [INV-xxx] tag, is acted on.

export function inboxConfigured(): boolean {
  return !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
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
  const out: ScanResult = { ok: true, configured: inboxConfigured(), checked: 0, processed: 0, ignored: 0, already_seen: 0, errors: [] };
  if (!out.configured) return { ...out, ok: false, errors: ["Gmail is not connected. Set GMAIL_USER and GMAIL_APP_PASSWORD."] };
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
