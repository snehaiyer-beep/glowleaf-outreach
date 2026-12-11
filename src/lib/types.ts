export type Outcome = "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED";

export interface Creator {
  creator_id: string;
  name: string;
  email: string;
  niche: string;
  standard_fee: number;
  max_fee: number;
}

export interface Invitation {
  invite_id: string;
  creator_id: string;
  campaign: string;
  deliverables: string;
  post_deadline: string;
  manager_email: string;
}

export interface Roster {
  creators: Creator[];
  invitations: Invitation[];
}

export interface HistoryItem {
  at: string;
  dir: "out" | "in" | "system";
  text: string;
}

export interface InviteState {
  invite_id: string;
  creator_id: string;
  name: string;
  email: string;
  campaign: string;
  deliverables: string;
  post_deadline: string;
  manager_email: string;
  standard_fee: number;
  max_fee: number;
  /** the fee currently on the table */
  offered_fee: number;
  /** we already came back once with the maximum */
  countered: boolean;
  /** we already asked once for clarification */
  clarified: boolean;
  reminded: boolean;
  do_not_contact: boolean;
  outcome: Outcome | null;
  final_fee: number | null;
  reason: string;
  history: HistoryItem[];
  updated_at: string;
}

export interface RunMeta {
  id: string;
  created_at: string;
  source: string;
  simulate: boolean;
  invite_ids: string[];
  reminder_due_at: string;
  giveup_due_at: string;
  reminders_done: boolean;
  giveup_done: boolean;
  summary_sent_at: string | null;
  /** set when the file was refused: what was wrong. Nothing was sent to creators. */
  rejected?: string[];
  /** optional extra inbox that gets a copy of the manager emails (Resend mirror) */
  test_email?: string;
}

export interface MailRecord {
  id: string;
  run_id: string;
  invite_id: string | null;
  kind: "offer" | "reminder" | "counter" | "clarify" | "confirm" | "decline" | "hold" | "escalation" | "summary" | "validation";
  to: string;
  subject: string;
  text: string;
  at: string;
  delivery: string;
}

export interface Classification {
  intent: "accept" | "counter" | "decline" | "unsubscribe" | "unclear" | "other_request";
  fee: number | null;
  requests: ("exclusivity" | "ad_usage" | "extra_deliverables" | "freebies" | "deadline_change" | "terms" | "other")[];
  note: string;
  reader: "gemini" | "rules";
}
