import type { InviteState } from "./types";

export const inr = (n: number) => `Rs ${n.toLocaleString("en-IN")}`;
const SIGN = "Warm regards,\nGlowleaf Creator Partnerships";
const first = (name: string) => name.split(/\s+/)[0] || name;
const brief = (s: InviteState) =>
  `Campaign: ${s.campaign}\nWhat we'd love from you: ${s.deliverables || "to be shared"}\nPost by: ${s.post_deadline || "to be shared"}`;

export const subj = (s: InviteState, rest: string) => `[${s.invite_id}] ${rest}`;

export function offerEmail(s: InviteState) {
  return {
    subject: subj(s, `Invitation to collaborate: ${s.campaign}`),
    text: `Hi ${first(s.name)},

Glowleaf would love to work with you on "${s.campaign}".

${brief(s)}
Fee: ${inr(s.offered_fee)}

If this works for you, just reply "yes". If you'd like a different fee, tell us the amount and we'll see what we can do. If it isn't for you, a quick "no" is perfectly fine.

${SIGN}`,
  };
}

export function reminderEmail(s: InviteState) {
  return {
    subject: subj(s, `Reminder: ${s.campaign}`),
    text: `Hi ${first(s.name)},

A gentle reminder about our invitation for "${s.campaign}".

${brief(s)}
Fee: ${inr(s.offered_fee)}

A quick "yes" or "no" is all we need. This is our only reminder, so we won't email again if we don't hear back.

${SIGN}`,
  };
}

export function counterEmail(s: InviteState) {
  return {
    subject: subj(s, `Re: ${s.campaign}`),
    text: `Hi ${first(s.name)},

Thank you for sharing your rate. The most we are able to offer for this campaign is ${inr(s.max_fee)}.

${brief(s)}
Fee: ${inr(s.max_fee)}

If ${inr(s.max_fee)} works for you, please reply "yes" and we'll lock it in.

${SIGN}`,
  };
}

export function clarifyEmail(s: InviteState) {
  return {
    subject: subj(s, `Quick question on ${s.campaign}`),
    text: `Hi ${first(s.name)},

Thanks for getting back to us! We weren't sure we understood your reply. Could you tell us clearly whether you'd like to go ahead?

${brief(s)}
Fee: ${inr(s.offered_fee)}

Please reply "yes" to accept this fee, "no" to pass, or tell us the fee you'd like.

${SIGN}`,
  };
}

export function confirmEmail(s: InviteState, fee: number) {
  return {
    subject: subj(s, `Confirmed: ${s.campaign}`),
    text: `Hi ${first(s.name)},

Wonderful, you're on board! Here is what we've locked in:

${brief(s)}
Agreed fee: ${inr(fee)}

We'll be in touch with next steps. Thank you!

${SIGN}`,
  };
}

export function politeNoEmail(s: InviteState) {
  return {
    subject: subj(s, `Re: ${s.campaign}`),
    text: `Hi ${first(s.name)},

Thank you so much for your time and for sharing your rate. Unfortunately we can't go beyond ${inr(s.max_fee)} for this campaign, so we won't be able to work together this time. We'd love to stay in touch for future campaigns.

${SIGN}`,
  };
}

export function holdEmail(s: InviteState) {
  return {
    subject: subj(s, `Re: ${s.campaign}`),
    text: `Hi ${first(s.name)},

Thanks for your note. We've passed your request on to our brand manager, who will reply to you directly.

${SIGN}`,
  };
}

export function escalationEmail(s: InviteState, creatorMessage: string, asked: string[], reason: string) {
  return {
    subject: `ESCALATION [${s.invite_id}]`,
    text: `A creator reply needs your decision.

Invite: ${s.invite_id}
Creator: ${s.name} <${s.email}>
Campaign: ${s.campaign}
Deliverables: ${s.deliverables}
Post deadline: ${s.post_deadline}
Fee on file: ${inr(s.standard_fee)} (approved maximum ${inr(s.max_fee)})

Why you're being asked: ${reason}
${asked.length ? `They asked for: ${asked.join(", ")}\n` : ""}
The creator wrote:
"${creatorMessage.trim()}"

What we did: nothing has been agreed or declined. The creator was told you will reply directly, and we won't email them again about this invitation.`,
  };
}

export function summaryEmail(lines: string[]) {
  return { subject: "Creator outreach summary", text: lines.join("\n") };
}

export function validationEmail(errors: string[], source: string) {
  return {
    subject: "Glowleaf upload problem - nothing was sent to creators",
    text: `We could not use the file${source ? ` "${source}"` : ""} you uploaded, so no emails went out to any creator.

What needs fixing:
${errors.map((e) => `- ${e}`).join("\n")}

Please correct the file and upload it again.`,
  };
}
