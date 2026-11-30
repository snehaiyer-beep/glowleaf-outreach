import { classifyReply, stripQuoted } from "./classify";
import { listMail, sendMail } from "./mailer";
import { getStore } from "./store";
import * as T from "./templates";
import type { Classification, InviteState, MailRecord, Outcome, Roster, RunMeta } from "./types";

// The rules from the brief live HERE, in plain code, not in a prompt:
//  - offer the standard fee on file
//  - a creator may be agreed with up to their approved maximum, never beyond it
//  - above the maximum: come back ONCE with the maximum, then a polite no
//  - exclusivity / ad reuse / anything else outside the brief: escalate, never agree, never refuse
//  - unclear reply: ask once, then treat as a no
//  - silence: one reminder, then NO_RESPONSE; a creator who asks to stop is never emailed again

const now = () => new Date().toISOString();
const rid = () => `run_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const minutes = (n: number) => n * 60_000;
const envMin = (name: string, dflt: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 && process.env[name] !== undefined && process.env[name] !== "" ? v : dflt;
};

const metaKey = (id: string) => `runs/${id}/meta.json`;
const invKey = (id: string, inv: string) => `runs/${id}/inv/${encodeURIComponent(inv)}.json`;

export async function getMeta(id: string): Promise<RunMeta | null> {
  if (!/^run_[a-z0-9]+$/.test(id)) return null;
  return getStore().get<RunMeta>(metaKey(id));
}

export async function getInvite(runId: string, inviteId: string): Promise<InviteState | null> {
  return getStore().get<InviteState>(invKey(runId, inviteId));
}

export async function getInvites(meta: RunMeta): Promise<InviteState[]> {
  const all = await Promise.all(meta.invite_ids.map((i) => getInvite(meta.id, i)));
  return all.filter((x): x is InviteState => !!x);
}

const save = (runId: string, s: InviteState) => {
  s.updated_at = now();
  return getStore().put(invKey(runId, s.invite_id), s);
};

const log = (s: InviteState, dir: "out" | "in" | "system", text: string) => s.history.push({ at: now(), dir, text });

async function mailCreator(runId: string, s: InviteState, kind: MailRecord["kind"], mail: { subject: string; text: string }) {
  if (s.do_not_contact) return null; // never email someone who asked us to stop
  const rec = await sendMail({ run_id: runId, invite_id: s.invite_id, kind, to: s.email, subject: mail.subject, text: mail.text });
  log(s, "out", `Emailed creator: ${mail.subject}`);
  return rec;
}

// ---------- start / reject ----------
export async function rejectRun(errors: string[], managerEmails: string[], source: string): Promise<RunMeta> {
  const t = Date.now();
  const meta: RunMeta = {
    id: rid(),
    created_at: now(),
    source,
    simulate: false,
    invite_ids: [],
    reminder_due_at: new Date(t).toISOString(),
    giveup_due_at: new Date(t).toISOString(),
    reminders_done: true,
    giveup_done: true,
    summary_sent_at: null,
    rejected: errors,
  };
  await getStore().put(metaKey(meta.id), meta);
  // Tell the manager clearly what is wrong. Nothing at all goes to creators.
  for (const to of managerEmails.slice(0, 5)) {
    const m = T.validationEmail(errors, source);
    await sendMail({ run_id: meta.id, invite_id: null, kind: "validation", to, subject: m.subject, text: m.text });
  }
  return meta;
}

export async function startRun(roster: Roster, opts: { source: string; simulate: boolean }): Promise<RunMeta> {
  const t = Date.now();
  const creators = new Map(roster.creators.map((c) => [c.creator_id.toLowerCase(), c]));
  const meta: RunMeta = {
    id: rid(),
    created_at: now(),
    source: opts.source,
    simulate: opts.simulate,
    invite_ids: roster.invitations.map((i) => i.invite_id),
    reminder_due_at: new Date(t + minutes(envMin("REMINDER_AFTER_MIN", 45))).toISOString(),
    giveup_due_at: new Date(t + minutes(envMin("GIVEUP_AFTER_MIN", 90))).toISOString(),
    reminders_done: false,
    giveup_done: false,
    summary_sent_at: null,
  };
  await getStore().put(metaKey(meta.id), meta);
  await getStore().put(`index/${meta.id}.json`, { id: meta.id, created_at: meta.created_at, invite_ids: meta.invite_ids });
  await Promise.all(
    roster.invitations.map(async (inv) => {
      const c = creators.get(inv.creator_id.toLowerCase())!;
      const s: InviteState = {
        ...inv,
        name: c.name,
        email: c.email,
        standard_fee: c.standard_fee,
        max_fee: c.max_fee,
        offered_fee: c.standard_fee,
        countered: false,
        clarified: false,
        reminded: false,
        do_not_contact: false,
        outcome: null,
        final_fee: null,
        reason: "",
        history: [],
        updated_at: now(),
      };
      await mailCreator(meta.id, s, "offer", T.offerEmail(s));
      await save(meta.id, s);
    }),
  );
  return meta;
}

// ---------- closing an invitation ----------
async function close(runId: string, s: InviteState, outcome: Outcome, reason: string, fee: number | null = null) {
  s.outcome = outcome;
  s.final_fee = outcome === "CONFIRMED" ? fee : null;
  s.reason = reason;
  log(s, "system", `${outcome}${fee !== null && outcome === "CONFIRMED" ? ` at ${fee}` : ""}: ${reason}`);
}

async function escalate(runId: string, s: InviteState, text: string, c: Classification) {
  const asked = c.requests.map((r) => (r === "ad_usage" ? "the right to reuse their content in ads" : r === "exclusivity" ? "exclusivity" : "something the brief doesn't cover"));
  const reason = c.requests.length
    ? "The creator asked for something the brief does not cover. This is your call."
    : "This reply needs your decision.";
  const m = T.escalationEmail(s, stripQuoted(text) || text, asked, reason);
  await close(runId, s, "ESCALATED", `Creator asked for ${asked.join(" and ") || "something outside the brief"} - sent to manager`);
  await sendMail({ run_id: runId, invite_id: s.invite_id, kind: "escalation", to: s.manager_email, subject: m.subject, text: m.text });
  await mailCreator(runId, s, "hold", T.holdEmail(s)); // neither a yes nor a no
}

// ---------- a creator replies ----------
export interface ReplyResult {
  ok: boolean;
  error?: string;
  invite?: InviteState;
  classification?: Classification;
  ignored?: boolean;
}

export async function handleReply(runId: string, inviteId: string, message: string, opts: { useLlm?: boolean } = {}): Promise<ReplyResult> {
  const meta = await getMeta(runId);
  if (!meta) return { ok: false, error: "Campaign not found" };
  const wanted = inviteId.trim().toLowerCase();
  const realId = meta.invite_ids.find((i) => i.toLowerCase() === wanted);
  if (!realId) return { ok: false, error: `Invitation ${inviteId} is not part of this campaign` };
  const s = await getInvite(runId, realId);
  if (!s) return { ok: false, error: "Invitation state missing" };
  const text = String(message ?? "");
  if (!text.trim()) return { ok: false, error: "The reply is empty" };

  log(s, "in", text.slice(0, 2000));
  if (s.outcome) {
    log(s, "system", `Message received after the invitation was already ${s.outcome}; no action taken`);
    await save(runId, s);
    return { ok: true, invite: s, ignored: true };
  }

  const c = await classifyReply(text, { creatorName: s.name, deliverables: s.deliverables, offeredFee: s.offered_fee }, opts);
  log(s, "system", `Read as: ${c.intent}${c.fee !== null ? ` (fee ${c.fee})` : ""}${c.requests.length ? ` [asked: ${c.requests.join(", ")}]` : ""} - ${c.note} (${c.reader})`);

  if (c.intent === "unsubscribe") {
    s.do_not_contact = true;
    await close(runId, s, "DECLINED", "Creator asked not to be emailed again");
  } else if (c.intent === "other_request" || c.requests.length) {
    await escalate(runId, s, text, c);
  } else if (c.intent === "accept") {
    await close(runId, s, "CONFIRMED", `Creator said yes to ${s.offered_fee}`, s.offered_fee);
    await mailCreator(runId, s, "confirm", T.confirmEmail(s, s.offered_fee));
  } else if (c.intent === "counter" && c.fee !== null) {
    if (c.fee <= s.max_fee) {
      // at or below the approved maximum: agree to exactly what they said
      await close(runId, s, "CONFIRMED", c.fee > s.standard_fee ? `Creator asked for ${c.fee}, within the approved maximum` : `Creator agreed to ${c.fee}`, c.fee);
      await mailCreator(runId, s, "confirm", T.confirmEmail(s, c.fee));
    } else if (!s.countered) {
      s.countered = true;
      s.offered_fee = s.max_fee;
      log(s, "system", `Asked for ${c.fee}, above the maximum ${s.max_fee}; came back once with the maximum`);
      await mailCreator(runId, s, "counter", T.counterEmail(s));
    } else {
      await close(runId, s, "DECLINED", `Still asking ${c.fee} after we offered the maximum ${s.max_fee}`);
      await mailCreator(runId, s, "decline", T.politeNoEmail(s));
    }
  } else if (c.intent === "decline") {
    await close(runId, s, "DECLINED", "Creator said no");
  } else {
    // unclear: ask once, then treat as a no
    if (!s.clarified) {
      s.clarified = true;
      await mailCreator(runId, s, "clarify", T.clarifyEmail(s));
    } else {
      await close(runId, s, "DECLINED", "Reply still unclear after we asked once - treated as a no");
    }
  }
  await save(runId, s);
  await maybeFinish(runId);
  return { ok: true, invite: s, classification: c };
}

// ---------- time: reminders and giving up ----------
export async function settle(runId: string, force?: "reminder" | "final" | "auto"): Promise<RunMeta | null> {
  const meta = await getMeta(runId);
  if (!meta || meta.rejected) return meta;
  const store = getStore();
  let remindDue = new Date(meta.reminder_due_at).getTime() <= Date.now();
  let giveDue = new Date(meta.giveup_due_at).getTime() <= Date.now();
  if (force === "reminder") remindDue = true;
  if (force === "final") remindDue = giveDue = true;
  if (force === "auto") {
    if (!meta.reminders_done) remindDue = true;
    else giveDue = true;
  }
  let changed = false;
  // the lock markers make sure a reminder / the give-up step runs exactly once even if two requests arrive together
  if (!meta.reminders_done && remindDue && (await store.putIfAbsent(`runs/${runId}/reminders.lock`, { at: now() }))) {
    const invs = await getInvites(meta);
    await Promise.all(
      invs
        .filter((s) => !s.outcome && !s.reminded && !s.do_not_contact)
        .map(async (s) => {
          s.reminded = true;
          await mailCreator(runId, s, "reminder", T.reminderEmail(s));
          await save(runId, s);
        }),
    );
    meta.reminders_done = true;
    changed = true;
  }
  if (!meta.giveup_done && giveDue && (meta.reminders_done || changed) && (await store.putIfAbsent(`runs/${runId}/giveup.lock`, { at: now() }))) {
    const invs = await getInvites(meta);
    await Promise.all(
      invs
        .filter((s) => !s.outcome)
        .map(async (s) => {
          await close(runId, s, "NO_RESPONSE", "No reply after one reminder");
          await save(runId, s);
        }),
    );
    meta.giveup_done = true;
    changed = true;
  }
  if (changed) {
    const fresh = (await getMeta(runId)) ?? meta;
    fresh.reminders_done = fresh.reminders_done || meta.reminders_done;
    fresh.giveup_done = fresh.giveup_done || meta.giveup_done;
    await store.put(metaKey(runId), fresh);
    await maybeFinish(runId);
  }
  return (await getMeta(runId)) ?? meta;
}

// ---------- the one summary email ----------
export function summaryLines(invs: InviteState[]): string[] {
  return invs.map((s) => `${s.invite_id} | ${s.outcome ?? "PENDING"} | ${s.outcome === "CONFIRMED" && s.final_fee !== null ? s.final_fee : "-"}`);
}

export async function maybeFinish(runId: string): Promise<boolean> {
  const meta = await getMeta(runId);
  if (!meta || meta.rejected || meta.summary_sent_at) return false;
  const invs = await getInvites(meta);
  if (invs.length !== meta.invite_ids.length || invs.some((s) => !s.outcome)) return false;
  // atomic: only one request can create this marker, so the summary is sent exactly once
  const won = await getStore().putIfAbsent(`runs/${runId}/summary.lock`, { at: now() });
  if (!won) return false;
  const byManager = new Map<string, InviteState[]>();
  for (const s of invs) byManager.set(s.manager_email, [...(byManager.get(s.manager_email) ?? []), s]);
  for (const [to, list] of byManager) {
    const m = T.summaryEmail(summaryLines(list));
    await sendMail({ run_id: runId, invite_id: null, kind: "summary", to, subject: m.subject, text: m.text });
  }
  meta.summary_sent_at = now();
  const fresh = (await getMeta(runId)) ?? meta;
  fresh.summary_sent_at = meta.summary_sent_at;
  await getStore().put(metaKey(runId), fresh);
  return true;
}

/** For replies that arrive by email: find the newest campaign that has this invitation and this creator. */
export async function findRunForInvite(inviteId: string, from: string): Promise<string | null> {
  const store = getStore();
  const keys = (await store.list("index")).sort().reverse().slice(0, 25);
  const wanted = inviteId.toLowerCase();
  for (const k of keys) {
    const idx = await store.get<{ id: string; invite_ids: string[] }>(k);
    const real = idx?.invite_ids.find((i) => i.toLowerCase() === wanted);
    if (!idx || !real) continue;
    const s = await getInvite(idx.id, real);
    if (s && (!from || from.toLowerCase().includes(s.email.toLowerCase()))) return idx.id;
  }
  return null;
}

// ---------- read model for the UI / API ----------
export async function view(runId: string, opts: { settle?: boolean } = {}) {
  let meta = opts.settle === false ? await getMeta(runId) : await settle(runId);
  if (!meta) return null;
  if (opts.settle !== false) meta = (await getMeta(runId)) ?? meta;
  const invites = await getInvites(meta);
  const mails = await listMail(runId);
  const open = invites.filter((s) => !s.outcome).length;
  const status = meta.rejected ? "rejected" : open === 0 && invites.length ? "complete" : "running";
  const summary = mails.filter((m) => m.kind === "summary");
  return {
    run_id: meta.id,
    status,
    created_at: meta.created_at,
    source: meta.source,
    simulate: meta.simulate,
    errors: meta.rejected ?? [],
    timers: { reminder_due_at: meta.reminder_due_at, giveup_due_at: meta.giveup_due_at, reminders_done: meta.reminders_done, giveup_done: meta.giveup_done },
    totals: {
      invitations: invites.length,
      open,
      confirmed: invites.filter((s) => s.outcome === "CONFIRMED").length,
      declined: invites.filter((s) => s.outcome === "DECLINED").length,
      no_response: invites.filter((s) => s.outcome === "NO_RESPONSE").length,
      escalated: invites.filter((s) => s.outcome === "ESCALATED").length,
    },
    invitations: invites.map((s) => ({
      invite_id: s.invite_id,
      creator_id: s.creator_id,
      creator: s.name,
      email: s.email,
      campaign: s.campaign,
      deliverables: s.deliverables,
      post_deadline: s.post_deadline,
      manager_email: s.manager_email,
      standard_fee: s.standard_fee,
      max_fee: s.max_fee,
      status: s.outcome ?? "PENDING",
      fee: s.outcome === "CONFIRMED" ? s.final_fee : null,
      offered_fee: s.offered_fee,
      reason: s.reason,
      do_not_contact: s.do_not_contact,
      history: s.history,
    })),
    summary_lines: status === "complete" ? summaryLines(invites) : [],
    summary_email_sent: !!meta.summary_sent_at || summary.length > 0,
    emails: mails,
  };
}

export type RunView = NonNullable<Awaited<ReturnType<typeof view>>>;
