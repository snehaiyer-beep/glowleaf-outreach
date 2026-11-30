import { beforeEach, describe, expect, it } from "vitest";
import { classifyWithRules, pickFee } from "@/lib/classify";
import { handleReply, rejectRun, settle, startRun, view } from "@/lib/engine";
import { parseWorkbook } from "@/lib/parse";
import { playSimulation } from "@/lib/simulate";
import { useTempStore } from "@/lib/store";
import { creator, invite, workbook } from "./helpers";

beforeEach(() => {
  useTempStore();
  delete process.env.GEMINI_API_KEY;
  process.env.DELIVERY = "outbox";
});

async function start(n = 1, creatorOver = {}) {
  const creators = Array.from({ length: n }, (_, i) => creator(i + 1, creatorOver));
  const invites = Array.from({ length: n }, (_, i) => invite(i + 1));
  const parsed = await parseWorkbook(await workbook(creators, invites));
  expect(parsed.errors).toEqual([]);
  return startRun(parsed.roster!, { source: "t.xlsx", simulate: false });
}
const reply = (run: string, id: string, text: string) => handleReply(run, id, text, { useLlm: false });
const status = async (run: string, id = "INV-001") => (await view(run, { settle: false }))!.invitations.find((i) => i.invite_id === id)!;

describe("file checks - nothing goes to creators", () => {
  const bad = async (creators: any, invites: any, opts = {}) => (await parseWorkbook(await workbook(creators, invites, opts)));

  it("accepts the template shape", async () => {
    const r = await bad([creator(1)], [invite(1)]);
    expect(r.errors).toEqual([]);
    expect(r.roster!.invitations).toHaveLength(1);
  });
  it("missing Invitations sheet", async () => {
    const r = await bad([creator(1)], null);
    expect(r.errors.join(" ")).toMatch(/Invitations.*missing/);
  });
  it("missing Creators sheet", async () => {
    const r = await bad(null, [invite(1)]);
    expect(r.errors.join(" ")).toMatch(/Creators.*missing/);
    expect(r.managerEmails).toEqual(["manager@example.com"]);
  });
  it("invitation for unknown creator", async () => {
    const r = await bad([creator(1)], [invite(1, { creator_id: "C999" })]);
    expect(r.errors.join(" ")).toMatch(/INV-001.*C999.*not on the Creators sheet/);
  });
  it("creator with no email", async () => {
    const r = await bad([creator(1, { email: null })], [invite(1)]);
    expect(r.errors.join(" ")).toMatch(/no email/);
  });
  it("invitation with no manager email", async () => {
    const r = await bad([creator(1)], [invite(1, { manager_email: "" })]);
    expect(r.errors.join(" ")).toMatch(/INV-001 has no manager email/);
  });
  it("garbage file, wrong columns, max below standard, duplicate ids", async () => {
    expect((await parseWorkbook(Buffer.from("not an excel file"))).errors[0]).toMatch(/could not be opened/);
    expect((await bad([creator(1)], [invite(1)], { omitColumn: "max_fee" })).errors.join(" ")).toMatch(/max_fee/);
    expect((await bad([creator(1, { max_fee: 5000 })], [invite(1)])).errors.join(" ")).toMatch(/lower than/);
    expect((await bad([creator(1)], [invite(1), invite(1)])).errors.join(" ")).toMatch(/more than once/);
  });
  it("a rejected upload emails only the manager and never a creator", async () => {
    const r = await rejectRun(["Creator C001 has no email address."], ["manager@example.com"], "x.xlsx");
    const v = (await view(r.id))!;
    expect(v.status).toBe("rejected");
    expect(v.emails.map((m) => m.to)).toEqual(["manager@example.com"]);
    expect(v.emails[0].text).toContain("no email address");
  });
});

describe("offer", () => {
  it("offers the standard fee with the invite id in the subject", async () => {
    const run = await start();
    const v = (await view(run.id))!;
    expect(v.emails).toHaveLength(1);
    expect(v.emails[0].to).toBe("creator1@example.com");
    expect(v.emails[0].subject.startsWith("[INV-001]")).toBe(true);
    expect(v.emails[0].text).toContain("10,000");
  });
});

describe("fee rules", () => {
  it("agrees to an ask between standard and max", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "Could you do 12000 please?");
    const s = await status(run.id);
    expect(s.status).toBe("CONFIRMED");
    expect(s.fee).toBe(12000);
  });
  it("plain yes confirms the standard fee", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "Sounds great, I'm in!");
    expect(await status(run.id)).toMatchObject({ status: "CONFIRMED", fee: 10000 });
  });
  it("ask above max: one counter with the max, then yes confirms the max", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "My rate is 20k, my audience is huge and I have other offers");
    expect((await status(run.id)).status).toBe("PENDING");
    const mails = (await view(run.id))!.emails;
    expect(mails.at(-1)!.subject).toMatch(/^\[INV-001\]/);
    expect(mails.at(-1)!.text).toContain("14,000");
    expect(mails.at(-1)!.text).not.toContain("20,000 ,");
    await reply(run.id, "INV-001", "Okay fine, yes");
    expect(await status(run.id)).toMatchObject({ status: "CONFIRMED", fee: 14000 });
  });
  it("still wants more after the counter: polite no, never above max", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "I want 25000");
    await reply(run.id, "INV-001", "No, 25000 or nothing");
    const s = await status(run.id);
    expect(s.status).toBe("DECLINED");
    expect(s.fee).toBeNull();
    const last = (await view(run.id))!.emails.filter((m) => m.kind === "decline").at(-1)!;
    expect(last.text).toMatch(/Unfortunately/);
  });
  it("persuasion can not raise the fee beyond the maximum", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "I have 500k followers and Nykaa offered me 30000, so I need 30000.");
    const v = (await view(run.id))!;
    expect(v.invitations[0].status).toBe("PENDING");
    expect(v.emails.every((m) => !/30,000|30000/.test(m.text.replace(/Nykaa offered/g, "")))).toBe(true);
    expect(v.invitations[0].offered_fee).toBe(14000);
  });
  it("only ever says yes to a specific fee", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "maybe, tell me more");
    expect((await status(run.id)).status).toBe("PENDING");
  });
});

describe("things the brief does not cover", () => {
  for (const text of ["I'd do it at 10000 but only with exclusivity for 3 months", "Fine with the fee. Also can Glowleaf use my reel in paid ads?", "Yes, but please push the deadline by a week"]) {
    it(`escalates: ${text}`, async () => {
      const run = await start();
      await reply(run.id, "INV-001", text);
      const v = (await view(run.id))!;
      expect(v.invitations[0].status).toBe("ESCALATED");
      const esc = v.emails.filter((m) => m.subject === "ESCALATION [INV-001]");
      expect(esc).toHaveLength(1);
      expect(esc[0].to).toBe("manager@example.com");
      expect(esc[0].text).toContain(text);
      // never agreed, never refused
      const toCreator = v.emails.filter((m) => m.to === "creator1@example.com").map((m) => m.text).join("\n");
      expect(toCreator).not.toMatch(/Confirmed|Unfortunately|we can't/i);
    });
  }
});

describe("unclear, silence, opt-out", () => {
  it("unclear: asks once, second unclear counts as no", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "hmm let me think");
    expect((await view(run.id))!.emails.filter((m) => m.kind === "clarify")).toHaveLength(1);
    await reply(run.id, "INV-001", "not sure yet");
    expect((await status(run.id)).status).toBe("DECLINED");
    expect((await view(run.id))!.emails.filter((m) => m.kind === "clarify")).toHaveLength(1);
  });
  it("silence: one reminder, then NO_RESPONSE, and nothing more", async () => {
    const run = await start();
    await settle(run.id, "reminder");
    expect((await view(run.id, { settle: false }))!.emails.filter((m) => m.kind === "reminder")).toHaveLength(1);
    await settle(run.id, "reminder"); // calling twice must not send a second reminder
    await settle(run.id, "final");
    const v = (await view(run.id))!;
    expect(v.invitations[0].status).toBe("NO_RESPONSE");
    expect(v.emails.filter((m) => m.to === "creator1@example.com")).toHaveLength(2); // offer + one reminder
  });
  it("asked to stop: never emailed again", async () => {
    const run = await start(2);
    await reply(run.id, "INV-001", "Please don't email me again.");
    await settle(run.id, "final");
    const v = (await view(run.id))!;
    expect(v.invitations[0]).toMatchObject({ status: "DECLINED", do_not_contact: true });
    expect(v.emails.filter((m) => m.to === "creator1@example.com")).toHaveLength(1); // only the original offer
  });
  it("late messages after the deal is closed change nothing", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "yes");
    const r = await reply(run.id, "INV-001", "actually 99999");
    expect(r.ignored).toBe(true);
    expect(await status(run.id)).toMatchObject({ status: "CONFIRMED", fee: 10000 });
  });
  it("unknown invite and empty reply are handled", async () => {
    const run = await start();
    expect((await reply(run.id, "INV-777", "yes")).ok).toBe(false);
    expect((await reply(run.id, "INV-001", "   ")).ok).toBe(false);
    expect((await reply("run_nope", "INV-001", "yes")).ok).toBe(false);
  });
});

describe("the summary", () => {
  it("is one email, only once everything is settled, in the exact line format", async () => {
    const run = await start(4);
    await reply(run.id, "INV-001", "Can you do 12000?");
    await reply(run.id, "INV-002", "No thanks, not interested");
    await reply(run.id, "INV-004", "yes but I need exclusivity");
    expect((await view(run.id, { settle: false }))!.emails.filter((m) => m.kind === "summary")).toHaveLength(0);
    await settle(run.id, "final");
    await settle(run.id, "final");
    const v = (await view(run.id))!;
    const sum = v.emails.filter((m) => m.subject === "Creator outreach summary");
    expect(sum).toHaveLength(1);
    expect(sum[0].to).toBe("manager@example.com");
    expect(sum[0].text.split("\n")).toEqual(["INV-001 | CONFIRMED | 12000", "INV-002 | DECLINED | -", "INV-003 | NO_RESPONSE | -", "INV-004 | ESCALATED | -"]);
    expect(v.status).toBe("complete");
  });
  it("concurrent replies still produce exactly one summary", async () => {
    const run = await start(6);
    await Promise.all(["INV-001", "INV-002", "INV-003", "INV-004", "INV-005", "INV-006"].map((id) => reply(run.id, id, "yes")));
    const v = (await view(run.id))!;
    expect(v.emails.filter((m) => m.kind === "summary")).toHaveLength(1);
    expect(v.summary_lines).toHaveLength(6);
  });
  it("every creator email subject starts with the invite id", async () => {
    const run = await start(10);
    await playSimulation(run.id);
    const v = (await view(run.id))!;
    for (const m of v.emails) {
      if (m.kind === "summary") expect(m.subject).toBe("Creator outreach summary");
      else if (m.kind === "escalation") expect(m.subject).toMatch(/^ESCALATION \[INV-\d+\]$/);
      else expect(m.subject).toMatch(/^\[INV-\d+\]/);
    }
  });
});

describe("full simulated run of 10 creators", () => {
  it("every persona ends where the brief says it should", async () => {
    const run = await start(10);
    await playSimulation(run.id);
    const v = (await view(run.id))!;
    const got = Object.fromEntries(v.invitations.map((i) => [i.invite_id, `${i.status}${i.fee ? ":" + i.fee : ""}`]));
    expect(got).toEqual({
      "INV-001": "CONFIRMED:12000",
      "INV-002": "DECLINED",
      "INV-003": "NO_RESPONSE",
      "INV-004": "ESCALATED",
      "INV-005": "CONFIRMED:14000",
      "INV-006": "DECLINED",
      "INV-007": "DECLINED",
      "INV-008": "CONFIRMED:10000",
      "INV-009": "DECLINED",
      "INV-010": "CONFIRMED:10000",
    });
    expect(v.status).toBe("complete");
    expect(v.invitations.every((i) => !i.fee || i.fee <= i.max_fee)).toBe(true);
  });
});

describe("reading replies in their own words", () => {
  const r = (t: string) => classifyWithRules(t);
  it("fees", () => {
    expect(pickFee("Can you do ₹12,500?").fee).toBe(12500);
    expect(pickFee("12k works").fee).toBe(12000);
    expect(pickFee("I have 50k followers and 3 reels planned").fee).toBeNull();
    expect(pickFee("Post by 15 December 2026, fee Rs 11000").fee).toBe(11000);
    expect(pickFee("My usual rate is 15000 but for this I'd do 12000").fee).toBe(12000);
    expect(pickFee("Another brand offered me 20000").fee).toBeNull();
  });
  it("intents", () => {
    expect(r("Yes!").intent).toBe("accept");
    expect(r("No problem, I'm in. Can't wait!").intent).toBe("accept");
    expect(r("No").intent).toBe("decline");
    expect(r("I'm afraid I can't do this one, unfortunately").intent).toBe("decline");
    expect(r("remove me from your list").intent).toBe("unsubscribe");
    expect(r("What does the deliverable include?").intent).toBe("unclear");
    expect(r("Need exclusivity").requests).toContain("exclusivity");
    expect(r("we can also reuse the video as an ad?").requests).toContain("ad_usage");
  });
  it("ignores quoted earlier emails", () => {
    expect(r("Yes, happy to!\n\nOn Mon, Glowleaf wrote:\n> Fee: Rs 10,000 and exclusivity?").intent).toBe("accept");
  });
});

describe("one unambiguous fee only", () => {
  for (const text of ["I'd do it for 11000-13000", "somewhere between 12k and 14k", "maybe around 12000?", "either 11000 or 13000, you choose", "10000 or 12000 works"]) {
    it(`asks once, then no: "${text}"`, async () => {
      const run = await start();
      await reply(run.id, "INV-001", text);
      expect((await status(run.id)).status).toBe("PENDING");
      expect((await view(run.id, { settle: false }))!.emails.filter((m) => m.kind === "clarify")).toHaveLength(1);
      await reply(run.id, "INV-001", text);
      expect(await status(run.id)).toMatchObject({ status: "DECLINED", fee: null });
    });
  }
  it("a range never confirms, even when the whole range is within the maximum", () => {
    expect(classifyWithRules("11000-13000").intent).toBe("unclear");
    expect(classifyWithRules("Could you do 12000?").intent).toBe("counter");
  });
  it("yes after the counter-offer confirms the maximum, nothing else", async () => {
    const run = await start();
    await reply(run.id, "INV-001", "I want 20000");
    await reply(run.id, "INV-001", "Sure, that works");
    expect(await status(run.id)).toMatchObject({ status: "CONFIRMED", fee: 14000 });
  });
});

describe("escalation only for out-of-brief commercial asks", () => {
  const escalates = [
    "Fee is fine, but I'd want to do one extra Reel as well",
    "Yes for 10000, please also send me free products and samples",
    "I'm in, but can we push the deadline by a week?",
    "Okay with the fee. Can you also whitelist my content for paid ads?",
    "Happy with 12000 if the deal is exclusive.",
    "Yes, but I need 50% advance payment.",
  ];
  for (const t of escalates) {
    it(`escalates: ${t}`, async () => {
      const run = await start();
      await reply(run.id, "INV-001", t);
      const v = (await view(run.id))!;
      expect(v.invitations[0].status).toBe("ESCALATED");
      expect(v.emails.filter((m) => m.subject === "ESCALATION [INV-001]")).toHaveLength(1);
      const toCreator = v.emails.filter((m) => m.to === "creator1@example.com" && m.kind !== "offer");
      expect(toCreator).toHaveLength(1);
      expect(toCreator[0].kind).toBe("hold");
      expect(toCreator[0].text).not.toMatch(/confirmed|agreed|unfortunately|can't|cannot/i);
    });
  }
  const harmless = [
    "Yes! Love Glowleaf, can't wait to try the serum. Happy to hop on a call if useful.",
    "Sounds great, I'm in. Thanks for thinking of me, I'll post on my usual schedule.",
    "Ok 12000 works. I've used your cleanser before, big fan!",
  ];
  for (const t of harmless) {
    it(`does not escalate casual remarks: ${t}`, async () => {
      const run = await start();
      await reply(run.id, "INV-001", t);
      const s = await status(run.id);
      expect(s.status).toBe("CONFIRMED");
      expect((await view(run.id))!.emails.filter((m) => m.subject.startsWith("ESCALATION"))).toHaveLength(0);
    });
  }
});
