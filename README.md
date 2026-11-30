# Glowleaf creator outreach

MESA Term 2 mid-term build: **Locking Creator Collaborations at Glowleaf**.

The brand manager uploads one Excel file (the roster). The app emails every invited creator, reads their replies, negotiates inside the approved fee limits, and then sends **one** summary email in which every creator is either `CONFIRMED`, `DECLINED`, `NO_RESPONSE` or `ESCALATED`. Anything that needs the manager gets its own `ESCALATION [INV-xxx]` email.

- Live app: https://glowleaf-outreach-ten.vercel.app
- Input: the template `Glowleaf_Input_Template.xlsx` (sheets `Creators` and `Invitations`, exact columns from the brief)

## How it works

| Step | What the app does |
|---|---|
| Upload | Checks the file first. Missing sheet / column, invitation for an unknown creator, creator with no email, invitation with no manager email (plus bad emails, bad fees, max below standard, duplicate IDs): **nothing is sent to creators**; the manager gets one email listing exactly what is wrong, and the same list is returned/shown. |
| Offer | Each creator gets the **standard fee on file**. Subject always starts `[INV-001] ...`. |
| Reply | The reply is read in the creator's own words (Gemini if a key is set, built-in rules otherwise). The reader only reports *what was said*; the rules below are plain code in `src/lib/engine.ts`, so no reply can push a fee past the maximum. |
| Fee ≤ approved max | Agree to exactly the fee the creator named → `CONFIRMED`. |
| Fee > approved max | Come back **once** with the maximum. If they still want more → polite no → `DECLINED`. Never above the max, whatever they say about audience or other offers. |
| Out-of-brief commercial, legal or policy asks: exclusivity, ad reuse / whitelisting, extra deliverables, freebies, a different posting deadline, advance payment or contract changes | Neither agreed nor refused. `ESCALATION [INV-xxx]` to the manager with the creator's exact words; creator gets a neutral "passed to our brand manager" note → `ESCALATED`. |
| Unclear reply | Ask once for clarification; still unclear → treated as a no. A range ("11-13k"), several amounts with no clear choice, or a hedge ("maybe around 12k") counts as unclear: only one explicit amount is ever confirmed. |
| No reply | One reminder, then `NO_RESPONSE`, never contacted again. |
| "Don't email me again" | Marked `DECLINED`, never emailed again. |
| Done | When every invitation is settled, exactly **one** `Creator outreach summary` email with lines like `INV-001 \| CONFIRMED \| 12000`. Sent once even if replies arrive at the same moment (atomic lock). |

Timing: reminders go out 45 min after upload and silent creators are closed out at 90 min (`REMINDER_AFTER_MIN`, `GIVEUP_AFTER_MIN`), inside the 2-hour target. Timers are evaluated whenever the campaign is read or touched. Buttons / the `advance` endpoint skip the wait.

## Using the app

1. Open the live link, choose the `.xlsx`. It starts by itself.
2. **Demo mode (default, ticked):** stand-in creators answer in their own words, ten personas in rotation (asks a bit more, declines, silent, wants exclusivity, asks too much then accepts the max, asks too much and insists, unclear twice, accepts, opts out, unclear then yes). Repeatable, and it exercises every rule.
3. **Manual mode:** untick the box, then type each creator's reply (or pick an example) and watch the status change.
4. Open "Emails the system sent" to see every email: the manager's escalations and summary, and what each creator received.

## API (for scripts)

All JSON, CORS open, no login.

| Call | Purpose |
|---|---|
| `POST /api/run` | One call start to finish. Multipart field `file` (or raw `.xlsx` body, or JSON `{file_base64}`). Optional `replies` = `{"INV-001":["Can you do 12000?"],"INV-003":[]}` (empty list = silent). Without `replies`, stand-in creators answer. Returns the final state. |
| `POST /api/campaigns` | Upload + send offers. `simulate=true` for stand-in creators; default `false`. |
| `POST /api/campaigns/:id/replies` | `{ "invite_id": "INV-001", "message": "yes" }` |
| `POST /api/campaigns/:id/advance` | `{ "stage": "reminder" \| "final" \| "auto" }` |
| `GET  /api/campaigns/:id` | Status, per-invitation outcome, `summary_lines`, all emails |
| `GET  /api/campaigns/:id/emails` | Outbox |
| `POST /api/inbound` | Email-reply webhook `{from, subject, text}`; invitation found from the `[INV-xxx]` subject tag |
| `GET  /api/health` | Liveness |

Invalid input returns HTTP 400 with `{ ok:false, message, errors:[...] }` and the app keeps running.

## Rubric map (Build Submission, 100 marks)

| Rubric item | Where it is covered |
|---|---|
| Link opens (10) | Public page, no login. `GET /api/health` returns ok. |
| Case tests pass (20) | Accepts the exact template format via UI upload or API; runs offer → replies → summary without breaking. `tests/engine.test.ts` (46 tests) covers the whole flow, including 10 creators at once and concurrent replies. |
| Output as expected (15) | Subjects `[INV-001] ...`, `ESCALATION [INV-004]`, `Creator outreach summary`; summary lines exactly `INV-001 \| CONFIRMED \| 12000`, `\| DECLINED \| -`, `\| NO_RESPONSE \| -`, `\| ESCALATED \| -`. |
| Exceptions as expected (15) | Bad / empty / non-Excel file, missing sheet or column, unknown creator, no creator email, no manager email, duplicate IDs, bad fees: clear error list, manager emailed, creators never emailed. Also: fee above max, unclear twice, silence, opt-out, late messages after close, unknown invite id, empty reply. |
| Demo video (20) | `DEMO_SCRIPT.md` (shot list and narration) |
| GitHub repo (10) | This repo, public, complete code, `.env.example`, no secrets committed |
| Vercel deployment (10) | Deployed from this repo with the Vercel CLI; state in a private Supabase Storage bucket |

## Decisions worth knowing

- Casual remarks ("love the brand", "happy to hop on a call") are not escalations; a valid fee plus a friendly note is simply confirmed.
- The summary uses the brief's exact format: `INV-002 | DECLINED | -` and `INV-003 | NO_RESPONSE | -`.
- A creator who names a fee *below* the standard fee is confirmed at the lower fee they named (they said yes to a specific fee).
- Numbers that are not fees (follower counts, "other brands pay X", dates, "2 reels") are ignored when reading a reply; if several different fees are named and it is not clear which is the ask, the reply counts as unclear (ask once).
- The reply reader (Gemini) can only **add** caution: if the rules spot exclusivity / ad reuse / an opt-out, the model cannot override that. A fee the model returns must literally appear in the creator's message.
- There is no real creator inbox in this build. All emails are written to the outbox (shown in the app and the API). `DELIVERY=resend` mirrors **manager** emails to one address (`MIRROR_TO`) to show real delivery; `DELIVERY=smtp` sends to the real addresses in the file. The app never sends to strangers by default, so it can not be used as a mail relay.
- Reminders and give-up are evaluated lazily (on read/touch) plus the demo buttons. A production deployment would add a per-minute scheduler.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000, data in ./data
npm test           # 46 tests
```

Environment variables are listed in `.env.example`. Nothing is required to run locally: without keys it uses the rules reader, a local folder for storage and the outbox for email.

## Layout

```
src/lib/parse.ts      Excel -> roster + every file check
src/lib/classify.ts   reads a creator reply (rules + optional Gemini)
src/lib/engine.ts     the rules from the brief, timers, escalation, the single summary
src/lib/mailer.ts     outbox + optional delivery
src/lib/simulate.ts   stand-in creators for demos
src/lib/store.ts      JSON store (Supabase Storage on Vercel, files locally)
src/app/api/**        HTTP API
src/app/page.tsx      the screen
tests/                vitest
```
