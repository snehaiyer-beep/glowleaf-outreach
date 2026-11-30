# Demo video script (about 3 minutes, screen recording, your own voice)

Record the live Vercel link. Speak in your own words; these are the beats and a few lines you can adapt.

**0:00 The problem (15 s)**
"Glowleaf runs about four influencer campaigns a month, and locking one takes nine days because the brand manager emails every creator herself. This app does it in a day: she uploads one Excel file and hears back once."

**0:15 The upload (20 s)**
Show the live page. Click *Download the template* and open it for two seconds: Creators sheet, Invitations sheet.
"One sheet has the creators with their standard and maximum fee, the other has the invitations for this campaign."

**0:35 Run the demo roster (40 s)**
Choose `Glowleaf_Demo_Roster.xlsx` (10 creators). Demo mode is ticked.
"Stand-in creators now reply in their own words. Everyone is accounted for."
Point at the table: Confirmed, Declined, No response, Needs a decision. Open one *Conversation*.

**1:15 The rules in action (60 s)** (click the rows as you speak)
- INV-001 asked for Rs 12,000, above standard but within the approved maximum, so confirmed at 12,000.
- INV-005 asked for far more than the maximum, the app came back once with the maximum, creator accepted: confirmed at the maximum, never above.
- INV-006 insisted on more than the maximum: polite no.
- INV-004 asked for exclusivity: the app neither agreed nor refused, it escalated to the manager.
- INV-007 was unclear twice: treated as a no. INV-003 never replied: one reminder, then no response.
- INV-009 asked not to be emailed again: never emailed again.

**2:15 What the manager receives (30 s)**
Open *Emails the system sent → To the manager*. Show `ESCALATION [INV-004]` (creator's exact words) and `Creator outreach summary` with lines like `INV-001 | CONFIRMED | 12000`. Then *To creators*: every subject starts with `[INV-001]`.

**2:45 Bad files (20 s)**
Upload a broken file (e.g. the template with the Invitations sheet deleted, or a creator with no email).
"The manager is told exactly what is wrong and nothing goes out to creators."

**3:05 Manual mode and wrap-up (20 s)**
Untick demo mode, upload the template, pick *My rate is Rs. 25,000, my audience is huge*, send. "It offers the maximum once, never more." Show the GitHub repo and Vercel dashboard for two seconds.
"Rules are plain code with 30 automated tests, so a clever reply can not push a fee past the maximum."
