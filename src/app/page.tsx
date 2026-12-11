"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RunView } from "@/lib/engine";

type Mail = RunView["emails"][number];
type Inv = RunView["invitations"][number];
interface Failure { message: string; errors: string[]; manager_notified?: string[]; emails?: Mail[] }

const rs = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `Rs ${n.toLocaleString("en-IN")}`);
const LABEL: Record<string, string> = { CONFIRMED: "Confirmed", DECLINED: "Declined", NO_RESPONSE: "No response", ESCALATED: "Needs your decision", PENDING: "Waiting" };
const SAMPLES = [
  "Sounds great, I'm in!",
  "Could you do Rs. 12,000 for this?",
  "My rate is Rs. 25,000, my audience is huge.",
  "Fee is fine, but I'd need exclusivity for 3 months.",
  "Can Glowleaf reuse my reel in paid ads?",
  "Thanks, but I'll pass this time.",
  "Hmm, let me think about it.",
  "Please don't email me again.",
];

const MOCK = [
  { id: "INV-001", name: "Riya Kapoor", niche: "Skincare", status: "CONFIRMED", fee: 12000, why: "Asked for Rs 12,000, within her approved maximum" },
  { id: "INV-002", name: "Aarav Mehta", niche: "Wellness", status: "DECLINED", fee: null, why: "Fully booked this month" },
  { id: "INV-003", name: "Sana Qureshi", niche: "Beauty", status: "NO_RESPONSE", fee: null, why: "No reply after one reminder" },
  { id: "INV-004", name: "Meera Nair", niche: "Skincare", status: "ESCALATED", fee: null, why: "Asked for exclusivity, sent to the manager" },
  { id: "INV-005", name: "Kabir Singh", niche: "Lifestyle", status: "CONFIRMED", fee: 12000, why: "Asked too much, accepted our maximum" },
  { id: "INV-006", name: "Tanya Bose", niche: "Beauty", status: "DECLINED", fee: null, why: "Still wanted more than the maximum" },
];

function Leaf({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M26 5C13 5 6 12 6 21c0 2 .4 3.6 1 5 1.4.6 3 1 5 1 9 0 14-7 14-22Z" fill="var(--sage)" />
      <path d="M8 25c4-7 9-11 15-15" stroke="var(--card)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export default function Home() {
  const [run, setRun] = useState<RunView | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [simulate, setSimulate] = useState(true);
  const [testEmail, setTestEmail] = useState("");
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "CONFIRMED" | "ESCALATED" | "DECLINED" | "NO_RESPONSE">("ALL");
  const [q, setQ] = useState("");
  const [inbox, setInbox] = useState<{ configured: boolean; last: string; auto: boolean }>({ configured: false, last: "", auto: false });
  const runIdRef = useRef("");
  const [gm, setGm] = useState<{ configured: boolean; connected: boolean; email?: string; needs_reconnect?: boolean; banner?: string }>({ configured: false, connected: false });
  const [tab, setTab] = useState<"manager" | "creators" | "all">("manager");
  const [replyInv, setReplyInv] = useState("");
  const [replyText, setReplyText] = useState("");
  const [note, setNote] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const inflight = useRef(false);

  const load = useCallback(async (id: string) => {
    const r = await fetch(`/api/campaigns/${id}`, { cache: "no-store" });
    const j = await r.json();
    if (j.ok) {
      setRun(j);
      setFailure(null);
    }
  }, []);

  runIdRef.current = run?.run_id || "";
  const scanInbox = useCallback(async () => {
    try {
      const r = await fetch("/api/inbox/scan", { method: "POST" });
      const j = await r.json();
      const msg = j.ok
        ? `Checked ${j.checked} new message${j.checked === 1 ? "" : "s"}: ${j.processed} read as replies, ${j.ignored} ignored (not from a creator on the roster).`
        : (j.errors || ["Inbox check failed"])[0];
      setInbox((s) => ({ ...s, last: `${new Date().toLocaleTimeString()} - ${msg}` }));
      if (runIdRef.current) await load(runIdRef.current);
    } catch {
      setInbox((s) => ({ ...s, last: "Could not reach the inbox check." }));
    }
  }, [load]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const g = q.get("gmail");
    const banner = g === "connected" ? `Gmail connected as ${q.get("as") || "your account"}.` : g ? `Gmail was not connected: ${q.get("reason") || "cancelled"}.` : "";
    fetch("/api/auth/google/status").then((r) => r.json()).then((j) => setGm({ configured: !!j.configured, connected: !!j.connected, email: j.email, needs_reconnect: j.needs_reconnect, banner: banner || undefined })).catch(() => {});
    if (g) window.history.replaceState(null, "", window.location.pathname + window.location.hash);
  }, []);

  useEffect(() => {
    fetch("/api/inbox/scan").then((r) => r.json()).then((j) => setInbox((s) => ({ ...s, configured: !!j.configured }))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!inbox.auto || !inbox.configured) return;
    const t = setInterval(scanInbox, 30000);
    return () => clearInterval(t);
  }, [inbox.auto, inbox.configured, scanInbox]);

  useEffect(() => {
    const id = window.location.hash.replace("#", "");
    if (/^run_[a-z0-9]+$/.test(id)) load(id).catch(() => {});
  }, [load]);

  async function post(url: string, body?: unknown) {
    const r = await fetch(url, { method: "POST", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }

  async function upload(file: File) {
    if (inflight.current) return;
    inflight.current = true;
    setBusy("Reading your file and contacting creators...");
    setFailure(null);
    setRun(null);
    setNote("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("simulate", String(simulate));
      if (testEmail.trim()) fd.append("test_email", testEmail.trim());
      const r = await fetch("/api/campaigns", { method: "POST", body: fd });
      const j = await r.json().catch(() => ({ ok: false, message: "The server sent back something unexpected. Please try again." }));
      if (j.ok) {
        setRun(j);
        window.location.hash = j.run_id;
        setTab("manager");
      } else {
        setFailure({ message: j.message || "The file could not be used.", errors: j.errors || [], manager_notified: j.manager_notified, emails: j.emails });
        if (j.run_id) window.location.hash = j.run_id;
      }
    } catch {
      setFailure({ message: "We couldn't reach the server. Check your connection and try again.", errors: [] });
    } finally {
      setBusy("");
      inflight.current = false;
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function runSample() {
    const b = await fetch("/Glowleaf_Demo_Roster.xlsx").then((r) => r.blob());
    await upload(new File([b], "Glowleaf_Demo_Roster.xlsx"));
  }

  async function action(label: string, fn: () => Promise<{ ok?: boolean; message?: string } & Partial<RunView>>) {
    setBusy(label);
    setNote("");
    try {
      const j = await fn();
      if (j.ok === false) setNote(j.message || "That did not work.");
      else if (j.run_id) setRun(j as RunView);
    } catch {
      setNote("We couldn't reach the server.");
    } finally {
      setBusy("");
    }
  }

  const sendReply = () =>
    action("Reading the reply...", async () => {
      const j = await post(`/api/campaigns/${run!.run_id}/replies`, { invite_id: replyInv, message: replyText });
      if (j.ok) {
        setReplyText("");
        if (j.ignored) setNote(`${replyInv} was already closed, so nothing changed.`);
        else if (j.read_as) setNote(`Read as: ${j.read_as.note || j.read_as.intent} (${j.read_as.reader})`);
        const r = await fetch(`/api/campaigns/${run!.run_id}`, { cache: "no-store" });
        return r.json();
      }
      return j;
    });

  const open = run?.invitations.filter((i) => i.status === "PENDING") ?? [];
  useEffect(() => {
    if (run && !open.find((i) => i.invite_id === replyInv)) setReplyInv(open[0]?.invite_id ?? "");
  }, [run, open, replyInv]);

  const managerMails = run?.emails.filter((m) => ["escalation", "summary", "validation"].includes(m.kind)) ?? [];
  const creatorMails = run?.emails.filter((m) => !["escalation", "summary", "validation"].includes(m.kind)) ?? [];
  const escalationMails = managerMails.filter((m) => m.kind === "escalation");
  const summaryMails = managerMails.filter((m) => m.kind === "summary");
  const shown = tab === "manager" ? managerMails : tab === "creators" ? creatorMails : run?.emails ?? [];

  return (
    <main>
      <div className="nav">
        <Leaf /> Glowleaf
        <span className="gmailbox" id="gmail-connect">
          {gm.connected ? (
            <>
              <span className="chip ok">Gmail connected: {gm.email}</span>
              <button onClick={async () => setGm(await fetch("/api/auth/google/status", { method: "POST" }).then((r) => r.json()))}>Disconnect</button>
            </>
          ) : gm.configured ? (
            <a className="btn primary" href="/api/auth/google">{gm.needs_reconnect ? "Reconnect Gmail" : "Connect Gmail"}</a>
          ) : (
            <span className="chip" title="Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET">Gmail sign-in not set up</span>
          )}
        </span>
      </div>
      {gm.banner && <div className={`banner ${gm.banner.startsWith("Gmail connected") ? "ok" : "bad"}`} role="status">{gm.banner}</div>}
      <header className="hero">
        <div className="eyebrow">Creator partnerships</div>
        <h1>Lock a campaign in a day, not nine.</h1>
        <p>Upload the creator list. We invite everyone, negotiate inside your approved fees, and send you one summary where every creator is confirmed or clearly accounted for.</p>
      </header>

      <div className="grid2">
        <section className="card" aria-label="Upload">
          <h2>Upload the roster</h2>
          <p className="lead">The Excel template with a Creators sheet and an Invitations sheet.</p>
          <div
            className={`drop ${dragOver ? "over" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f && !busy) upload(f);
            }}
          >
            <Leaf size={34} />
            <div className="big">Drop your .xlsx here</div>
            <div className="small">or choose it from your computer. It starts straight away.</div>
            <input
              ref={fileRef}
              id="roster-file"
              name="file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={!!busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload(f);
              }}
            />
          </div>
          <label className="toggle">
            <input type="checkbox" checked={simulate} onChange={(e) => setSimulate(e.target.checked)} disabled={!!busy} />
            <span>Demo mode: stand-in creators reply automatically. <span className="small">Untick to type each creator&apos;s reply yourself.</span></span>
          </label>
          <label className="small" style={{ display: "block", marginTop: 14 }}>
            Test inbox (optional): also email a copy of the manager emails here
            <input
              id="test-email"
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="you@example.com"
              disabled={!!busy}
              style={{ display: "block", width: "100%", marginTop: 6, font: "inherit", padding: "10px 12px", borderRadius: 12, border: "1px solid var(--line)", background: "var(--bg)", color: "var(--ink)" }}
            />
          </label>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="primary" disabled={!!busy} onClick={runSample}>Try the sample roster</button>
            <a className="btn" href="/Glowleaf_Input_Template.xlsx">Download template</a>
            <a className="btn" href="/Glowleaf_Demo_Roster.xlsx">Demo roster (10 creators)</a>
          </div>
          {busy && (
            <p role="status" style={{ marginTop: 14 }}>
              <span className="spin" />
              {busy}
            </p>
          )}
        </section>

        <section className="card" aria-label="How it works">
          <h2>How it works</h2>
          <div className="steps">
            <div className="step"><span className="n">1</span><div><b>Everyone is invited</b><span className="small">Each creator gets the standard fee on file, by email.</span></div></div>
            <div className="step"><span className="n">2</span><div><b>Replies are read and handled</b><span className="small">Fees up to the approved maximum are agreed. Never above it. Exclusivity or ad reuse goes to you.</span></div></div>
            <div className="step"><span className="n">3</span><div><b>You hear back once</b><span className="small">One summary email, every invitation accounted for, within two hours.</span></div></div>
          </div>
        </section>
      </div>

      {!run && !failure && !busy && (
        <section className="card" aria-label="Rules" id="rules">
          <h2>The rules, in plain English</h2>
          <p className="lead">Each one is enforced in code and covered by automated tests, so the agent can never talk itself into a bad deal.</p>
          <div className="rules">
            {[
              ["Offer", "Every creator is offered the standard fee on file."],
              ["Asks up to the max", "A creator who asks for more, up to their approved maximum, is agreed to."],
              ["Asks above the max", "One counter at the maximum, never above it. Still more? A polite no."],
              ["Out-of-brief asks", "Exclusivity, ad reuse, extra deliverables, free products or a new deadline: not agreed, not refused. The manager gets an ESCALATION email."],
              ["Unclear reply", "One clarification question. A range or several numbers counts as unclear. Still unclear? Treated as a no."],
              ["No reply", "One reminder at 45 minutes. Still silent at 90: NO_RESPONSE."],
              ["Opt-out", "Asked not to be emailed? Never emailed again in this campaign."],
              ["A deal", "Only when a creator clearly says yes to one specific fee."],
            ].map(([t, d]) => (
              <div key={t} className="rule"><b>{t}</b><span>{d}</span></div>
            ))}
          </div>
          <div className="stats" style={{ marginTop: 16, marginBottom: 0 }}>
            <div className="stat"><b>~9 days</b><span>to lock a campaign by hand today</span></div>
            <div className="stat c"><b>2 hours</b><span>target: every creator settled after upload</span></div>
          </div>
        </section>
      )}

      {!run && !failure && !busy && (
        <section className="card sample" aria-label="Sample preview">
          <span className="sample-tag">SAMPLE PREVIEW - not your data</span>
          <h2>What you will see</h2>
          <p className="lead">A glance at a finished campaign. Upload a file, or try the sample roster, to run a real one.</p>
          <div className="stats">
            <div className="stat c"><b>2</b><span>Confirmed</span></div>
            <div className="stat d"><b>2</b><span>Declined</span></div>
            <div className="stat"><b>1</b><span>No response</span></div>
            <div className="stat e"><b>1</b><span>Needs your decision</span></div>
          </div>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Creator</th><th>Status</th><th>Fee</th><th>What happened</th></tr></thead>
              <tbody>
                {MOCK.map((m) => (
                  <tr key={m.id}>
                    <td><b>{m.name}</b><div className="code">{m.niche}</div></td>
                    <td><span className={`pill ${m.status}`}>{LABEL[m.status]}</span></td>
                    <td>{m.fee ? rs(m.fee) : "-"}</td>
                    <td>{m.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {failure && (
        <section className="card" role="alert" aria-label="Problem with the file">
          <div className="banner bad">
            {failure.message}
            {failure.errors.length > 0 && (
              <ul>
                {failure.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
          <p className="small">
            {failure.manager_notified?.length ? `We emailed the brand manager (${failure.manager_notified.join(", ")}) about this.` : "No manager email could be read from the file, so the problem is shown here only."} Nothing was sent to any creator. Fix the file and upload it again.
          </p>
        </section>
      )}

      {run && run.status !== "rejected" && (
        <>
          <section className="card" aria-label="Result">
            <h2>Where things stand</h2>
            {run.status === "complete" ? (
              <div className="banner ok" role="status">All {run.totals.invitations} invitations are settled. The manager has been sent the summary email.</div>
            ) : (
              <div className="banner warn" role="status">{run.totals.open} of {run.totals.invitations} invitations are still waiting on a creator.</div>
            )}
            <div className="stats">
              <div className="stat c"><b>{run.totals.confirmed}</b><span>Confirmed</span></div>
              <div className="stat d"><b>{run.totals.declined}</b><span>Declined</span></div>
              <div className="stat"><b>{run.totals.no_response}</b><span>No response</span></div>
              <div className="stat e"><b>{run.totals.escalated}</b><span>Needs a decision</span></div>
              <div className="stat"><b>{run.totals.open}</b><span>Waiting</span></div>
            </div>
            {(() => {
              const conf = run.invitations.filter((i) => i.status === "CONFIRMED");
              const value = conf.reduce((a, i) => a + (i.fee || 0), 0);
              const saved = conf.reduce((a, i) => a + Math.max(0, i.max_fee - (i.fee || 0)), 0);
              const n = run.totals.invitations || 1;
              const done = run.totals.invitations - run.totals.open;
              const seg = [
                ["CONFIRMED", run.totals.confirmed],
                ["ESCALATED", run.totals.escalated],
                ["DECLINED", run.totals.declined],
                ["NO_RESPONSE", run.totals.no_response],
                ["PENDING", run.totals.open],
              ] as const;
              return (
                <div id="kpis">
                  <div className="kpis">
                    <div className="kpi"><span>Resolved</span><b>{done} / {run.totals.invitations}</b><span>{Math.round((done / n) * 100)}% of the campaign</span></div>
                    <div className="kpi"><span>Confirmed deals</span><b>{rs(value)}</b><span>{conf.length} creator{conf.length === 1 ? "" : "s"} locked in</span></div>
                    <div className="kpi"><span>Held below the cap</span><b>{rs(saved)}</b><span>vs. approved maximums</span></div>
                    <div className="kpi"><span>Over the cap</span><b>Rs 0</b><span>no deal above a maximum, ever</span></div>
                  </div>
                  {(() => {
                    const ceiling = run.invitations.reduce((a, i) => a + i.max_fee, 0);
                    return (
                      <div style={{ marginBottom: 12 }}>
                        <div className="small">Budget committed: {rs(value)} of {rs(ceiling)} approved ceiling</div>
                        <div className="obar" role="progressbar" aria-label="Budget committed against ceiling" aria-valuenow={value} aria-valuemin={0} aria-valuemax={ceiling}>
                          <i className="o-CONFIRMED" style={{ flex: value || 0.0001 }} />
                          <i style={{ flex: Math.max(ceiling - value, 1), background: "var(--bg2)" }} />
                        </div>
                      </div>
                    );
                  })()}
                  <div className="obar" aria-label="Outcome mix">
                    {seg.map(([k, v]) => (v ? <i key={k} className={`o-${k}`} style={{ flex: v }} title={`${LABEL[k]}: ${v}`} /> : null))}
                  </div>
                  <div className="row" style={{ margin: "12px 0" }}>
                    {(["ALL", "PENDING", "CONFIRMED", "ESCALATED", "DECLINED", "NO_RESPONSE"] as const).map((f) => (
                      <button key={f} className="fchip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                        {f === "ALL" ? "All" : LABEL[f]} ({f === "ALL" ? run.invitations.length : run.invitations.filter((i) => i.status === f).length})
                      </button>
                    ))}
                    <input className="search" type="search" placeholder="Search creator or INV id" aria-label="Search creators" value={q} onChange={(e) => setQ(e.target.value)} />
                  </div>
                </div>
              );
            })()}
            <div className="tablewrap">
              <table>
                <thead>
                  <tr><th>Invite</th><th>Creator</th><th>Status</th><th>Agreed fee</th><th>What happened</th></tr>
                </thead>
                <tbody>
                  {run.invitations.filter((i: Inv) => (filter === "ALL" || i.status === filter) && (!q.trim() || `${i.invite_id} ${i.creator} ${i.email}`.toLowerCase().includes(q.trim().toLowerCase()))).map((i: Inv) => (
                    <tr key={i.invite_id} data-invite={i.invite_id}>
                      <td><b>{i.invite_id}</b></td>
                      <td>{i.creator}<div className="small">{i.email}</div></td>
                      <td><span className={`pill ${i.status}`}>{LABEL[i.status] ?? i.status}</span><div className="code">{i.status}</div></td>
                      <td>{i.status === "CONFIRMED" ? rs(i.fee) : "-"}<div className="small">on file {rs(i.standard_fee)} / max {rs(i.max_fee)}</div></td>
                      <td>
                        {i.reason || (i.status === "PENDING" ? `Offer of ${rs(i.offered_fee)} sent, waiting for a reply` : "")}
                        <details className="hist"><summary>Conversation</summary>{i.history.map((h, k) => <div key={k}>{h.dir === "in" ? "Creator: " : h.dir === "out" ? "We: " : "Note: "}{h.text}</div>)}</details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {run.summary_lines.length > 0 && (
            <section className="card" aria-label="Summary">
              <h2>Creator outreach summary</h2>
              <p className="small">This is exactly what the manager receives, in one email.</p>
              <pre className="summary" id="summary-lines">{run.summary_lines.join("\n")}</pre>
            </section>
          )}

          <section className="card" aria-label="Clock controls" id="clock-controls">
            <h2>Move the clock</h2>
            <p className="lead">Real timing: one reminder at {mins(run.created_at, run.timers.reminder_due_at)} min, silent creators closed out at {mins(run.created_at, run.timers.giveup_due_at)} min, inside the two-hour target. Skip the wait with one click:</p>
            <div className="clock">
              <button className="clockbtn" disabled={!!busy || run.timers.reminders_done || run.status === "complete"} onClick={() => action("Sending the one reminder...", () => post(`/api/campaigns/${run.run_id}/advance`, { stage: "reminder" }))}>
                <b>+{mins(run.created_at, run.timers.reminder_due_at)} min</b>
                <span>{run.timers.reminders_done ? "Reminder sent" : "Send the one reminder"}</span>
              </button>
              <span className="arrow" aria-hidden="true">&rarr;</span>
              <button className="clockbtn" disabled={!!busy || run.timers.giveup_done || run.status === "complete"} onClick={() => action("Closing out silent creators...", () => post(`/api/campaigns/${run.run_id}/advance`, { stage: "final" }))}>
                <b>+{mins(run.created_at, run.timers.giveup_due_at)} min</b>
                <span>{run.timers.giveup_done ? "Silent creators closed out" : "Close out silent creators"}</span>
              </button>
              <span className="arrow" aria-hidden="true">&rarr;</span>
              <div className={`clockbtn end ${run.status === "complete" ? "done" : ""}`}>
                <b>Summary</b>
                <span>{run.status === "complete" ? "Sent to the manager" : "Sent once all are settled"}</span>
              </div>
            </div>
            {open.length > 0 && (
              <div className="row" style={{ marginTop: 12 }}>
                <button className="primary" disabled={!!busy} onClick={() => action("Letting stand-in creators reply...", () => post(`/api/campaigns/${run.run_id}/simulate`))}>Let stand-in creators reply, then run the clock out</button>
              </div>
            )}
            {note && <p role="status" style={{ marginTop: 10 }}><b>{note}</b></p>}
          </section>

          {open.length > 0 && (
            <section className="card" aria-label="Replies">
              <h2>Type a creator&apos;s reply</h2>
              <div className="row" style={{ marginBottom: 10 }}>
                <select value={replyInv} onChange={(e) => setReplyInv(e.target.value)} aria-label="Invitation">
                  {open.map((i) => <option key={i.invite_id} value={i.invite_id}>{i.invite_id} - {i.creator}</option>)}
                </select>
                <select aria-label="Example replies" value="" onChange={(e) => e.target.value && setReplyText(e.target.value)}>
                  <option value="">Example replies...</option>
                  {SAMPLES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Type what the creator wrote back, in their own words" aria-label="Creator reply" />
              <div className="row" style={{ marginTop: 10 }}>
                <button className="primary" disabled={!!busy || !replyText.trim() || !replyInv} onClick={sendReply}>Send this reply</button>
              </div>
            </section>
          )}
          {open.length === 0 && note && <p role="status"><b>{note}</b></p>}

          {inbox.configured && (
            <section className="card" aria-label="Gmail inbox" id="gmail-inbox">
              <h2>Gmail inbox</h2>
              <p className="lead">Creator replies are read straight from the connected Gmail inbox. Only mail from creators on the roster with the [INV-xxx] subject is used. Everything else is left alone.</p>
              <div className="row">
                <button className="primary" onClick={scanInbox}>Check the inbox now</button>
                <label className="toggle" style={{ margin: 0 }}>
                  <input type="checkbox" checked={inbox.auto} onChange={(e) => setInbox((s) => ({ ...s, auto: e.target.checked }))} />
                  <span>Check every 30 seconds while this tab is open</span>
                </label>
              </div>
              {inbox.last && <p role="status" className="small" style={{ marginTop: 10 }}>{inbox.last}</p>}
            </section>
          )}

          <section className="card" aria-label="Emails" id="outbox">
            <h2>Outbox: every email the system sent</h2>
            <div className="chips">
              <span className="chip">{creatorMails.length} to creators <code>[INV-xxx]</code></span>
              <span className="chip esc">{escalationMails.length} <code>ESCALATION [INV-xxx]</code></span>
              <span className="chip ok">{summaryMails.length} <code>Creator outreach summary</code></span>
            </div>
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={tab === "manager"} onClick={() => setTab("manager")}>Manager inbox ({managerMails.length})</button>
              <button role="tab" aria-selected={tab === "creators"} onClick={() => setTab("creators")}>Creator emails ({creatorMails.length})</button>
              <button role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>All ({run.emails.length})</button>
            </div>
            {shown.map((m) => <MailCard key={m.id} m={m} />)}
            {shown.length === 0 && <p className="small">Nothing here yet.</p>}
          </section>
        </>
      )}

      {failure?.emails && failure.emails.length > 0 && (
        <section className="card" aria-label="Emails">
          <h2>Email sent to the manager</h2>
          {failure.emails.map((m) => <MailCard key={m.id} m={m} />)}
        </section>
      )}

      <footer>API for scripts: <code>POST /api/campaigns</code> (file), <code>POST /api/run</code> (file, start to finish), <code>GET /api/campaigns/:id</code>. See the README.</footer>
    </main>
  );
}

function mins(a: string, b: string) {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
}

function MailCard({ m }: { m: Mail }) {
  return (
    <details className={`mail ${m.kind === "escalation" ? "esc" : ""}`} open={m.kind === "escalation" || m.kind === "summary"}>
      <summary>
        <span><b>{m.subject}</b></span>
        <span className="small">to {m.to}</span>
      </summary>
      <pre>{m.text}</pre>
      <div className="small" style={{ padding: "6px 12px" }}>{m.delivery}</div>
    </details>
  );
}
