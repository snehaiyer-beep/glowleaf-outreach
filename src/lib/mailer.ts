import nodemailer from "nodemailer";
import { getStore } from "./store";
import { accessToken, gmailSend, gmailStatus } from "./googleAuth";
import type { MailRecord } from "./types";

// Every email is written to the outbox (the app shows it, GET /api/campaigns/:id/emails returns it).
// Delivery on top of that is chosen with DELIVERY:
//   outbox  (default) nothing leaves the app            - safe for demos and automated tests
//   resend  manager emails are mirrored to MIRROR_TO     - proves real delivery, can not spam strangers
//   smtp    emails really go to the addresses in the file

const MANAGER_KINDS = new Set(["escalation", "summary", "validation"]);
const rand = () => Math.random().toString(36).slice(2, 8);

export async function sendMail(m: Omit<MailRecord, "id" | "at" | "delivery">): Promise<MailRecord> {
  const mode = (process.env.DELIVERY || "outbox").toLowerCase();
  let delivery = "outbox";
  try {
    if (mode === "resend" && MANAGER_KINDS.has(m.kind) && process.env.RESEND_API_KEY) {
      // copies go to MIRROR_TO plus the optional test inbox typed in on the upload form (stored on the run)
      const meta = await getStore().get<{ test_email?: string }>(`runs/${m.run_id}/meta.json`).catch(() => null);
      const targets = [...new Set([process.env.MIRROR_TO, meta?.test_email].filter((x): x is string => !!x).map((x) => x.trim()))];
      const results = await Promise.all(
        targets.map(async (to) => {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
            body: JSON.stringify({
              from: process.env.RESEND_FROM || "Glowleaf Outreach <onboarding@resend.dev>",
              to: [to],
              subject: m.subject,
              text: `(Copy. In production this goes to ${m.to})\n\n${m.text}`,
            }),
            signal: AbortSignal.timeout(6000),
          }).catch(() => null);
          return res?.ok ? `ok ${to}` : `failed ${to} (${res ? res.status : "no response"})`;
        }),
      );
      if (results.length) delivery = results.every((r) => r.startsWith("ok")) ? "outbox + mirrored by Resend" : `outbox (mirror: ${results.join(", ")})`;
    } else if (mode === "gmail" && (await accessToken())) {
      const me = (await gmailStatus()).email || "me";
      const r = await gmailSend(m.to, m.subject, m.text, me);
      delivery = r.ok ? `sent by Gmail (${me})` : `outbox (gmail failed: ${r.error})`;
    } else if (mode === "gmail" && process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
      const t = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
      });
      await t.sendMail({ from: `Glowleaf Outreach <${process.env.GMAIL_USER}>`, to: m.to, subject: m.subject, text: m.text });
      delivery = "sent by Gmail";
    } else if (mode === "smtp" && process.env.SMTP_HOST) {
      const t = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT || 587) === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      });
      await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: m.to, subject: m.subject, text: m.text });
      delivery = "sent by SMTP";
    }
  } catch (e) {
    delivery = `outbox (delivery failed: ${(e as Error).message.slice(0, 80)})`;
  }
  const rec: MailRecord = { ...m, id: `${Date.now().toString(36)}-${rand()}`, at: new Date().toISOString(), delivery };
  await getStore().put(`runs/${m.run_id}/mail/${rec.id}.json`, rec);
  return rec;
}

export async function listMail(runId: string): Promise<MailRecord[]> {
  const store = getStore();
  const keys = await store.list(`runs/${runId}/mail`);
  const all = await Promise.all(keys.map((k) => store.get<MailRecord>(k)));
  return all.filter((x): x is MailRecord => !!x).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}
