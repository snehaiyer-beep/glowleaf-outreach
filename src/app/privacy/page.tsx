export const metadata = { title: "Privacy - Glowleaf Outreach" };

export default function Privacy() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "40px 18px 80px" }}>
      <h1>Privacy</h1>
      <p>Glowleaf Outreach is a student project built for the Mesa School of Business T2 mid-term.</p>
      <h2>What the app does with Gmail</h2>
      <p>
        If you press Connect Gmail, the app asks Google for permission to send email from your account and to read
        replies in your inbox. It sends only the campaign emails for the roster you upload, and it reads only unread
        replies that come from creators on that roster and carry the [INV-xxx] subject tag. All other mail is left
        untouched and is never stored.
      </p>
      <h2>What is stored</h2>
      <p>
        The uploaded roster, the campaign emails and outcomes, and the connection token that lets the app reach your
        mailbox. Nothing is shared with third parties or used for advertising.
      </p>
      <h2>Your control</h2>
      <p>Use Disconnect in the page header to remove the connection, or revoke access at myaccount.google.com/permissions.</p>
    </main>
  );
}
