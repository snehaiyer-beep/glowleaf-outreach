import { getInvites, getMeta, handleReply, settle } from "./engine";
import { inr } from "./templates";
import type { InviteState } from "./types";

// Stand-in creators for demos and for automated runs (no real creator inbox exists in this build).
// Each invitation gets one of ten personas, chosen by its position in the file, so a run is repeatable.
// They answer in their own words and exercise every rule in the brief.

export const PERSONAS = [
  "asks for a bit more (within the maximum)",
  "declines",
  "never replies",
  "wants exclusivity",
  "asks too much, then takes the maximum",
  "asks too much and insists",
  "unclear twice",
  "accepts the standard fee",
  "asks not to be emailed again",
  "unclear, then says yes",
] as const;

const round500 = (n: number) => Math.round(n / 500) * 500;

export function personaFor(index: number) {
  return index % PERSONAS.length;
}

/** What the persona writes, turn by turn. An empty list means silence. */
export function scriptFor(persona: number, s: Pick<InviteState, "standard_fee" | "max_fee">): string[] {
  const std = s.standard_fee;
  const max = s.max_fee;
  switch (persona) {
    case 0: {
      let ask = round500(std * 1.2);
      if (ask <= std) ask = std + 500;
      if (ask > max) ask = max;
      return [`Thanks for reaching out, I'd love to be part of this! Could you do ${inr(ask).replace("Rs ", "Rs. ")} for the Reel and Stories? Happy to go ahead at that.`];
    }
    case 1:
      return ["Thanks for thinking of me, but I'm fully booked this month so I'll have to pass."];
    case 2:
      return [];
    case 3:
      return [`I'd be glad to do it, the fee is fine. But I'd need 3 months of exclusivity so no other skincare brand gets featured. Is that okay?`];
    case 4: {
      const ask = round500(max * 1.5);
      return [`My rate for this is Rs. ${ask.toLocaleString("en-IN")}, my audience is very engaged.`, `Okay, ${inr(max).replace("Rs ", "Rs. ")} works for me. Let's do it!`];
    }
    case 5: {
      const ask = round500(max * 1.4);
      return [`I usually charge Rs. ${ask.toLocaleString("en-IN")} for a Reel and Stories, and I have other offers.`, `Sorry, I can't go below Rs. ${ask.toLocaleString("en-IN")}.`];
    }
    case 6:
      return ["Hmm, let me think about it.", "Not sure yet, will see."];
    case 7:
      return ["Sounds great, I'm in! Happy with the standard fee."];
    case 8:
      return ["Please don't email me again."];
    default:
      return ["Maybe? Tell me more.", `Okay, yes, I'm in at ${inr(std).replace("Rs ", "Rs. ")}.`];
  }
}

/** Plays every persona to the end, then lets the clock run out for anyone who stayed silent. */
export async function playSimulation(runId: string) {
  const meta = await getMeta(runId);
  if (!meta) throw new Error("Campaign not found");
  const invs = await getInvites(meta);
  const scripts = invs.map((s, i) => ({ id: s.invite_id, msgs: scriptFor(personaFor(i), s) }));
  // all creators write at the same time; each creator's own messages stay in order
  await Promise.all(
    scripts.map(async ({ id, msgs }) => {
      for (const m of msgs) await handleReply(runId, id, m, { useLlm: false });
    }),
  );
  await settle(runId, "reminder");
  await settle(runId, "final");
}
