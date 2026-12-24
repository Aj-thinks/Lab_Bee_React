// Scheduled email intake: every few minutes, read new mails from the RFQ mailbox,
// analyse them and create/update feasibility requests, then send or queue the
// thank-you emails for new enquiries (autoReply/thankYou.js).
//
// On/off, minutes between runs and the first look-back are set on the Enquiry
// Automation page (automation/settings.js). Their defaults are the old env vars
// EMAIL_INTAKE_ENABLED, EMAIL_INTAKE_INTERVAL_MIN and EMAIL_INTAKE_FIRST_LOOKBACK_H.
// A check every minute applies a change without restarting the backend.

const schedule = require("node-schedule");
const { db } = require("../../db");
const { runIntakeOnce } = require("./intakeService");
const { processPendingEmails } = require("./requestService");
const { migrateFeasibilityForEmailIntake } = require("../feasibility_tables");
const settings = require("../automation/settings");
const { runThankYou } = require("../autoReply/thankYou");

const OVERLAP_MIN = 15; // re-check a little before the last run; stored mails are skipped

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

let running = false;

//Start of the window to check: shortly before the last successful run of this
//mailbox, so switching RFQ_MAILBOX and back does not skip the mails in between.
const checkSince = async (mailbox) => {
  const [last] = await query(
    "SELECT started_at FROM intake_runs WHERE status = 'success' AND mailbox = ? ORDER BY id DESC LIMIT 1",
    [mailbox],
  );
  if (last) return new Date(new Date(last.started_at).getTime() - OVERLAP_MIN * 60 * 1000);
  const hours = settings.current().first_lookback_h;
  return new Date(Date.now() - hours * 60 * 60 * 1000);
};

//One full run. Skips if the previous run is still going.
const runScheduledIntake = async () => {
  if (running) return { skipped: true };
  running = true;
  const startedAt = new Date();
  let runId = null;
  try {
    const mailbox = process.env.RFQ_MAILBOX;
    const since = await checkSince(mailbox);
    const res = await query(
      "INSERT INTO intake_runs (started_at, checked_since, mailbox, status) VALUES (?, ?, ?, 'running')",
      [startedAt, since, mailbox],
    );
    runId = res.insertId;

    const mails = await runIntakeOnce({ since });
    const requests = await processPendingEmails(db);
    // Thank-you emails never fail the run
    await runThankYou().catch((err) => console.error("[thank-you] failed:", err.message));

    await query(
      `UPDATE intake_runs SET finished_at = NOW(), status = 'success', mails_seen = ?,
         mail_counts = ?, request_counts = ?, input_tokens = ?, output_tokens = ?
       WHERE id = ?`,
      [
        mails.seen,
        JSON.stringify(mails.counts),
        JSON.stringify(requests.counts),
        mails.input,
        mails.output,
        runId,
      ],
    );
    const created = requests.counts.create || 0;
    if (mails.seen || requests.total) {
      console.log(
        `[email-intake] ${mails.seen} mail(s) checked, ${requests.total} handled, ${created} new request(s)`,
      );
    }
    return { mails, requests };
  } catch (err) {
    console.error("[email-intake] run failed:", err.message);
    if (runId) {
      await query(
        "UPDATE intake_runs SET finished_at = NOW(), status = 'failed', error = ? WHERE id = ?",
        [err.message, runId],
      ).catch(() => {});
    }
    return { error: err.message };
  } finally {
    running = false;
  }
};

let lastStart = 0;
let readingResumed = false;

//Every minute: run when the intake is on and its interval has passed.
const tick = async () => {
  try {
    await settings.load();
  } catch (err) {
    console.error("[email-intake] could not read the settings:", err.message);
  }
  const s = settings.current();
  if (!s.intake_enabled) return;
  if (!readingResumed) {
    readingResumed = true;
    require("../enquiry/readQueue").resumeReading().catch((err) => console.error("[tests] resume failed:", err.message));
  }
  if (Date.now() - lastStart < s.intake_interval_min * 60 * 1000 - 5000) return;
  lastStart = Date.now();
  await runScheduledIntake();
};

const startEmailIntake = async () => {
  await migrateFeasibilityForEmailIntake();
  await settings.load();
  // Mark runs left as 'running' by a server restart as failed
  await query(
    "UPDATE intake_runs SET status = 'failed', error = 'server restarted during run' WHERE status = 'running'",
  );
  schedule.scheduleJob("* * * * *", tick);
  const s = settings.current();
  console.log(
    s.intake_enabled
      ? `[email-intake] enabled, checking ${process.env.RFQ_MAILBOX} every ${s.intake_interval_min} min`
      : "[email-intake] off (turn it on on the Enquiry Automation page)",
  );
};

module.exports = { startEmailIntake, runScheduledIntake };
