// Which recent new enquiries WOULD get the thank-you email, with or without the
// brochures, and why. Sends nothing and writes nothing (it only reads the database
// and the mailbox). Use it to check the rules on real mail before switching on.
//
// Usage (from the Backend folder):
//   node FeasibilityAutomation/scripts/thankYouDryRun.js --days 30
//
// The age limit is ignored here (old mails are checked as if they had just come in);
// the other settings are the ones saved on the Enquiry Automation page.

const path = require("path");
const envFile = process.env.NODE_ENV === "production" ? ".env.production" : ".env.development";
require("dotenv").config({ path: path.join(__dirname, "..", "..", envFile) });

const { db } = require("../../db");
const settings = require("../automation/settings");
const { decide } = require("../autoReply/thankYou");

const args = process.argv.slice(2);
const i = args.indexOf("--days");
const days = parseInt(i !== -1 ? args[i + 1] : "30") || 30;

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

(async () => {
  await settings.load();
  const s = { ...settings.current(), max_age_hours: 24 * (days + 1) };
  const rows = await query(
    `SELECT * FROM inbound_emails WHERE request_action = 'create' AND mailbox = ?
       AND received_at >= NOW() - INTERVAL ? DAY ORDER BY id`,
    [process.env.RFQ_MAILBOX, days],
  );
  console.log(`${rows.length} mail(s) created an enquiry in the last ${days} days (${process.env.RFQ_MAILBOX})\n`);
  const counts = { reply: 0, brochures: 0, skip: 0 };
  for (const r of rows) {
    const when = new Date(r.received_at).toISOString().slice(0, 10);
    let line;
    try {
      const d = await decide(r, s);
      if (d.ok) {
        counts.reply++;
        if (d.brochures.isNew) counts.brochures++;
        line = `REPLY${d.brochures.isNew ? " + brochures" : "            "}  (${d.brochures.why})`;
      } else {
        counts.skip++;
        line = `skip               (${d.reason})`;
      }
    } catch (err) {
      line = `error              (${err.message})`;
    }
    console.log(`${when}  ${String(r.from_address).padEnd(36).slice(0, 36)}  ${line}\n            ${String(r.subject).slice(0, 90)}`);
  }
  console.log(`\nWould reply: ${counts.reply} (with brochures: ${counts.brochures}); skipped: ${counts.skip}. Nothing was sent.`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
