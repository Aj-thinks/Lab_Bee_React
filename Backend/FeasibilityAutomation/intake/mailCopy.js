// Lab Bee's own copy of the emails that matter for enquiries, so that deleting a mail in
// Outlook loses nothing: fetchBundle (intakeService.js) reads the copy when the original
// is gone. Kept for enquiries, confidential mails and mails still waiting for the AI; not
// for staff mail, newsletters and the like.
//
//   <rfq-files>/<year>/email-<inbound_emails.id>/_mail/mail.eml   the whole mail
//                                                     /mail.json  what Graph says about it
//                                                       (recipients, categories, body as text)
//
// inbound_emails.mail_copy: 1 = kept, 0 = no copy (not needed, or the mail was already
// gone), NULL = not done yet (keepMissing tries it at the next run).

const path = require("path");
const fs = require("fs-extra");
const { db } = require("../../db");
const graph = require("../mailSource/graphAdapter");
const { parseEmail } = require("../mailSource/parseEmail");
const { BASE_DIR } = require("../enquiry/attachments");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

const BACKFILL_DAYS = 90;
const BACKFILL_PER_RUN = 20;
const NOT_KEPT = ["not_rfq", "internal_discussion"];

const isNeeded = (row) => row.decision !== "internal" && !(row.decision === "analysed" && NOT_KEPT.includes(row.classification));

const folderOf = (id, receivedAt) =>
  path.join(BASE_DIR, String((receivedAt ? new Date(receivedAt) : new Date()).getFullYear()), `email-${id}`, "_mail");

const setState = (id, state) => query("UPDATE inbound_emails SET mail_copy = ?, updated_at = updated_at WHERE id = ?", [state, id]);

//Keep a copy of one stored mail, or remove it when it turned out not to be an enquiry.
//row: id, received_at, decision, classification. msg: as returned by graph.getMessage.
const keepCopy = async (row, msg, mailbox) => {
  const folder = folderOf(row.id, row.received_at);
  if (!isNeeded(row)) {
    await fs.remove(folder);
    return setState(row.id, 0);
  }
  if (!(await fs.pathExists(path.join(folder, "mail.json")))) {
    const mime = await graph.getMime(msg.id, mailbox);
    await fs.outputFile(path.join(folder, "mail.eml"), mime);
    await fs.writeJson(path.join(folder, "mail.json"), msg); // last: a copy counts only when complete
  }
  return setState(row.id, 1);
};

//The kept mail as { msg, attachments, forwarded } - the same as from the mailbox - or null.
const readCopy = async (row) => {
  const folder = folderOf(row.id, row.received_at);
  if (!(await fs.pathExists(path.join(folder, "mail.json")))) return null;
  const msg = await fs.readJson(path.join(folder, "mail.json"));
  const mail = await parseEmail(await fs.readFile(path.join(folder, "mail.eml")));
  return { msg, attachments: mail.attachments.map((a) => ({ ...a, kind: "file" })), forwarded: mail.forwarded };
};

//Copies still missing: mails read before copies were kept, or a download that failed.
const keepMissing = async () => {
  const rows = await query(
    `SELECT id, graph_message_id, mailbox, received_at, decision, classification FROM inbound_emails
     WHERE mail_copy IS NULL AND received_at >= NOW() - INTERVAL ? DAY ORDER BY id DESC LIMIT ?`,
    [BACKFILL_DAYS, BACKFILL_PER_RUN],
  );
  for (const row of rows) {
    try {
      if (!isNeeded(row)) await setState(row.id, 0);
      else {
        const { msg } = await locate(row.graph_message_id, (id) => graph.getMessage(id, row.mailbox || undefined).then((m) => ({ msg: m })), row.mailbox || undefined);
        await keepCopy(row, msg, row.mailbox || undefined);
      }
    } catch (err) {
      if (err.gone) await setState(row.id, 0);
      else console.error(`[email-intake] no copy of email ${row.id} yet:`, err.message);
    }
  }
};

/**
 * Do something with a mail in the mailbox, also after it was moved to another folder (it
 * then has a new Graph id, which is saved). A mail that is not in the mailbox any more
 * throws an error with gone = true and stored = its inbound_emails row (if there is one).
 */
const locate = async (graphMessageId, action, mailbox) => {
  try {
    return await action(graphMessageId);
  } catch (err) {
    if (err.status !== 404 || err.code !== "ErrorItemNotFound") throw err;
    // BINARY: Graph ids differ in capital and small letters
    const [stored] = await query("SELECT id, internet_message_id, received_at FROM inbound_emails WHERE graph_message_id = BINARY ? LIMIT 1", [graphMessageId]);
    if (!stored) throw err;
    const id = await graph.findByInternetId(stored.internet_message_id, mailbox);
    if (id && id !== graphMessageId) {
      const result = await action(id);
      await query("UPDATE inbound_emails SET graph_message_id = ?, updated_at = updated_at WHERE id = ?", [id, stored.id]);
      return result;
    }
    throw Object.assign(new Error("The email was deleted from the mailbox"), { status: 404, code: err.code, gone: true, stored });
  }
};

module.exports = { keepCopy, readCopy, keepMissing, locate };
