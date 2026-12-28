// Thank-you email to every new enquiry that reaches the RFQ mailbox
// (QUOTATION_AUTOMATION_PLAN.md section 4).
//
// After each mailbox run, every mail that created a new enquiry is looked at once:
//  - not suitable (staff mail, restricted customer, automatic sender, sales@ only in Cc ...)
//    -> recorded as "skipped" with the reason;
//  - suitable -> "waiting" (mode "approve": a person clicks Send on the Enquiry
//    Automation page) or sent at once (mode "auto").
// New customers (no contact in the last N months) also get the brochures.
//
// The text is fixed (written by Administration on the settings page), never by the AI.
// Confidential enquiries get it too, because no AI is involved; only mail FROM a
// restricted domain (HAL, BEL, DRDO ...) does not.
// It is sent as a reply in the customer's own thread from the mailbox, so a copy is in
// Sent Items. Only a server with MAILBOX_SEND_ALLOWED=true sends (see automation/settings.js).

const path = require("path");
const MailComposer = require("nodemailer/lib/mail-composer");
const { db } = require("../../db");
const graph = require("../mailSource/graphAdapter");
const { locate } = require("../intake/mailCopy");
const settings = require("../automation/settings");
const { isInternal, isForward, FREE_MAIL_DOMAINS } = require("../intake/emailIntakeAgent");
const { isRestrictedSender } = require("../intake/confidentialityPolicy");
const { BASE_DIR } = require("../enquiry/attachments");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });

const FILES_DIR = path.join(BASE_DIR, "auto-reply");
const MAX_BROCHURE_BYTES = 2 * 1024 * 1024; // all active brochures together (Graph limit 4 MB, encoded twice)
const MAX_ATTEMPTS = 3;
const ENQUIRY_CLASSES = ["new_enquiry", "service_enquiry"];

const AUTOMATIC_SENDER = /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|bounce[s]?|notification[s]?|alert[s]?)@/i;

// Confidential mails are not classified by the AI, so what is clearly not a new
// enquiry is recognised by the subject: replies, slots, orders, tender portals
const CONFIDENTIAL_NOT_NEW = /^\s*re\s*:|\b(slots?|po|purchase order|work order|tenders?|bids?)\b/i;

const mailbox = () => (process.env.RFQ_MAILBOX || "").toLowerCase();
const lower = (s) => String(s || "").trim().toLowerCase();
const domainOf = (a) => lower(a).split("@")[1] || "";

// ---------------------------------------------------------------------------
// Text

const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

//"Sharma, Rahul" -> "Rahul Sharma"; no usable name -> "Sir/Madam".
const greetingName = (displayName) => {
  let n = String(displayName || "").replace(/["']/g, "").trim();
  if (!n || n.includes("@")) return "Sir/Madam";
  const parts = n.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 2) n = `${parts[1]} ${parts[0]}`;
  return n;
};

const stripRe = (subject) => String(subject || "").replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, "").trim();

//The thank-you text for one mail: placeholders filled, the brochure paragraph only
//for new customers. Returns { text, html }.
const renderText = (s, { name, subject, withBrochures }) => {
  let text = (s.thank_you_text || "")
    .replace(/\{name\}/g, greetingName(name))
    .replace(/\{subject\}/g, stripRe(subject) || "your enquiry")
    .replace(/\{brochure\}/g, withBrochures ? s.brochure_text || "" : "");
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  const html = text
    .split(/\n\s*\n/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  return { text, html };
};

//The customer's mail quoted under the reply, as Outlook does.
const quoteOriginal = (info) => {
  const who = (r) => (r?.emailAddress ? `${r.emailAddress.name || ""} <${r.emailAddress.address}>`.trim() : "");
  const header = [
    ["From", who(info.from)],
    ["Sent", info.receivedDateTime ? new Date(info.receivedDateTime).toUTCString() : ""],
    ["To", (info.toRecipients || []).map(who).join("; ")],
    ["Subject", info.subject || ""],
  ];
  const body = String(info.body?.content || "").slice(0, 20000);
  return {
    html:
      `<hr style="border:none;border-top:1px solid #ccc"><p style="font-size:13px">` +
      header.map(([k, v]) => `<b>${k}:</b> ${escapeHtml(v)}`).join("<br>") +
      `</p><div style="font-size:13px">${escapeHtml(body).replace(/\n/g, "<br>")}</div>`,
    text: `\n\n-----\n${header.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${body}`,
  };
};

const activeBrochures = () => query("SELECT * FROM auto_reply_files WHERE active = 1 ORDER BY sort_order, id");

const buildMime = (opts) =>
  new Promise((resolve, reject) => {
    new MailComposer(opts).compile().build((err, msg) => (err ? reject(err) : resolve(msg)));
  });

const brochureAttachments = async () =>
  (await activeBrochures()).map((f) => ({ filename: f.file_name, path: path.join(FILES_DIR, f.stored_name) }));

// ---------------------------------------------------------------------------
// Checks

//Is this a new customer (no contact in the last `months`)? For company addresses the
//domain is compared, for Gmail and other free mail the exact address.
//Returns { isNew, why }.
const newCustomerCheck = async ({ address, emailId, requestId }, months) => {
  const addr = lower(address);
  const free = FREE_MAIL_DOMAINS.test(addr);
  const domain = domainOf(addr);
  const since = new Date(Date.now() - months * 30.44 * 24 * 60 * 60 * 1000);
  const match = (col) => (free ? [`LOWER(${col}) = ?`, addr] : [`LOWER(${col}) LIKE ?`, `%@${domain}`]);

  const checks = [
    ["an earlier email", "inbound_emails", "from_address", "received_at", "id <> ? AND (request_id IS NULL OR request_id <> ?)", [emailId, requestId || 0]],
    ["an earlier enquiry", "feasibility_requests", "contact_email", "created_at", "id <> ?", [requestId || 0]],
    ["a quotation", "bea_quotations_table", "customer_email", "quote_given_date", "1 = 1", []],
    ["a thank-you with brochures", "auto_replies", "to_address", "done_at", "status = 'sent' AND with_brochures = 1", []],
  ];
  for (const [label, table, col, dateCol, extra, extraParams] of checks) {
    const [where, value] = match(col);
    const [hit] = await query(`SELECT 1 AS x FROM ${table} WHERE ${where} AND ${dateCol} >= ? AND ${extra} LIMIT 1`, [value, since, ...extraParams]);
    if (hit) return { isNew: false, why: `${label} in the last ${months} months` };
  }
  // The mailbox's Sent Items also cover the years before Lab Bee
  try {
    const sent = await graph.searchSentItems(free ? addr : domain);
    const ours = (r) => (free ? lower(r.emailAddress?.address) === addr : domainOf(r.emailAddress?.address) === domain);
    if (sent.some((m) => new Date(m.sentDateTime) >= since && [...(m.toRecipients || []), ...(m.ccRecipients || [])].some(ours))) {
      return { isNew: false, why: `we wrote to them in the last ${months} months (Sent Items)` };
    }
  } catch (err) {
    console.error("[thank-you] Sent Items search failed:", err.message);
  }
  return { isNew: true, why: `no contact in the last ${months} months` };
};

const isAutomaticMail = (headers) => {
  const auto = lower(headers["auto-submitted"]);
  if (auto && auto !== "no") return "automatic reply";
  if (/bulk|list|junk/.test(lower(headers.precedence))) return "bulk or mailing-list mail";
  if (headers["list-id"] || headers["list-unsubscribe"]) return "mailing-list or newsletter";
  if (headers["x-auto-response-suppress"] && /all|oof|autoreply/i.test(headers["x-auto-response-suppress"])) return "automatic mail";
  return null;
};

//Has someone from the lab already written in this thread after the customer's mail?
const staffReplied = async (conversationId, receivedAt) => {
  if (!conversationId) return false;
  const msgs = await graph.threadMessages(conversationId);
  return msgs.some((m) => {
    const from = lower(m.from?.emailAddress?.address);
    const at = new Date(m.sentDateTime || m.receivedDateTime || 0);
    return !m.isDraft && (from === mailbox() || isInternal(from)) && at > new Date(receivedAt);
  });
};

const sentToday = async () => {
  const [r] = await query("SELECT COUNT(*) AS n FROM auto_replies WHERE status = 'sent' AND done_at >= CURDATE()");
  return r.n;
};

//The mail to answer, also when it was moved to another folder
const replyInfo = (email) => locate(email.graph_message_id, graph.getReplyInfo, email.mailbox || undefined);

//Decide about one new-enquiry mail. Returns { ok, reason, info, brochures }.
const decide = async (row, s) => {
  const skip = (reason) => ({ ok: false, reason });
  const from = lower(row.from_address);
  const confidential = row.decision === "confidential";
  if (isRestrictedSender(from)) return skip("restricted customer: staff handle it");
  if (!confidential && row.decision !== "analysed") return skip("staff mail");
  if (confidential && CONFIDENTIAL_NOT_NEW.test(row.subject || "")) return skip("not a new enquiry (by the subject; confidential, not read by the AI)");
  if (!confidential && !ENQUIRY_CLASSES.includes(row.classification)) return skip(`not a new enquiry (${String(row.classification || "unknown").replace(/_/g, " ")})`);
  if (!from) return skip("no sender address");
  // A customer forwarding their own mail to sales@ is a real enquiry; only staff are skipped
  if (isInternal(from)) return skip(isForward(row.subject) ? "forwarded by staff" : "sent by staff");
  if (AUTOMATIC_SENDER.test(from)) return skip("automatic sender address");
  const tests = settings.listOf(s.test_addresses).map(lower);
  if (tests.length && !tests.includes(from)) return skip("not in the test address list");
  if (Date.now() - new Date(row.received_at).getTime() > s.max_age_hours * 3600 * 1000) return skip(`older than ${s.max_age_hours} hours`);

  let info;
  try {
    info = await replyInfo(row);
  } catch (err) {
    if (err.gone) return skip("the email was deleted from the mailbox");
    throw err;
  }
  const autoMail = isAutomaticMail(info.headers);
  if (autoMail) return skip(autoMail);
  const inTo = (info.toRecipients || []).some((r) => lower(r.emailAddress?.address) === mailbox());
  if (!inTo) return skip(`${mailbox()} was not in To (only Cc or Bcc)`);
  const [again] = await query(
    `SELECT 1 AS x FROM auto_replies WHERE to_address = ? AND status IN ('sent', 'waiting')
       AND created_at >= NOW() - INTERVAL 24 HOUR AND inbound_email_id <> ? LIMIT 1`,
    [from, row.id],
  );
  if (again) return skip("this sender already got a thank-you in the last 24 hours");
  if (await staffReplied(row.conversation_id, row.received_at)) return skip("a staff member already replied");

  const brochures = await newCustomerCheck({ address: from, emailId: row.id, requestId: row.request_id }, s.brochure_months);
  return { ok: true, info, brochures };
};

// ---------------------------------------------------------------------------
// Sending

const logOnEnquiry = (requestId, note) => {
  if (!requestId) return Promise.resolve();
  const { logEvent } = require("../enquiry/workflow");
  return logEvent(requestId, "thank_you", { note }).catch((err) => console.error("[thank-you] timeline:", err.message));
};

//Send the thank-you for one auto_replies row (reply in the customer's thread).
const sendOne = async (reply, { userId = null, info = null } = {}) => {
  const s = settings.current();
  settings.checkPlaceholders(s); // a text saved before this check existed
  const [email] = await query("SELECT * FROM inbound_emails WHERE id = ?", [reply.inbound_email_id]);
  if (!email) throw fail(404, "The email is no longer stored");
  try {
    info = info || (await replyInfo(email));
  } catch (err) {
    if (!err.gone) throw err;
    // A reply in the customer's thread needs their mail
    await query("UPDATE auto_replies SET status = 'skipped', reason = 'the email was deleted from the mailbox', done_at = NOW() WHERE id = ?", [reply.id]);
    throw fail(409, "The customer's email was deleted from the mailbox, so the thank-you can't be sent as a reply. Write to the customer from Outlook.");
  }
  const withBrochures = !!reply.with_brochures;
  const body = renderText(s, { name: email.from_name, subject: email.subject, withBrochures });
  const quote = quoteOriginal(info);
  const to = info.replyTo?.[0]?.emailAddress || info.from?.emailAddress || { address: email.from_address };
  await query("UPDATE auto_replies SET attempts = attempts + 1 WHERE id = ?", [reply.id]);
  try {
    const mime = await buildMime({
      from: process.env.RFQ_MAILBOX,
      to: { name: to.name || "", address: to.address },
      subject: `RE: ${stripRe(email.subject)}`,
      html: `<div style="font-family:Calibri,Arial,sans-serif;font-size:14px">${body.html}</div>${quote.html}`,
      text: body.text + quote.text,
      inReplyTo: info.internetMessageId || undefined,
      references: info.internetMessageId || undefined,
      // RFC 3834: marks it as an automatic reply, so other auto-responders don't answer it
      headers: userId ? {} : { "Auto-Submitted": "auto-replied", "X-Auto-Response-Suppress": "All" },
      attachments: withBrochures ? await brochureAttachments() : [],
    });
    await graph.replyWithMime(info.id || email.graph_message_id, mime); // info.id: also after a move
  } catch (err) {
    await query("UPDATE auto_replies SET status = 'failed', error = ? WHERE id = ?", [err.message, reply.id]);
    throw err;
  }
  await query("UPDATE auto_replies SET status = 'sent', error = NULL, done_at = NOW(), sent_by = ? WHERE id = ?", [userId, reply.id]);
  await logOnEnquiry(
    reply.request_id,
    `Thank-you email sent to ${reply.to_address}${withBrochures ? " with the brochures (new customer)" : ""}${userId ? "" : " automatically"}`,
  );
};

//Look at new-enquiry mails not looked at yet; send or queue the suitable ones.
//Called after every mailbox run (intakeScheduler.js).
const runThankYou = async () => {
  const s = settings.current();
  if (s.thank_you_mode === "off") return { off: true };
  if (!settings.sendAllowed()) return { notAllowed: true };
  await settings.ensureTables();

  const counts = {};
  const rows = await query(
    `SELECT ie.* FROM inbound_emails ie
     LEFT JOIN auto_replies ar ON ar.inbound_email_id = ie.id
     WHERE ie.request_action = 'create' AND ar.id IS NULL AND ie.mailbox = ?
       AND ie.received_at >= ? AND ie.received_at >= NOW() - INTERVAL ? HOUR
     ORDER BY ie.id LIMIT 30`,
    [process.env.RFQ_MAILBOX, new Date(s.thank_you_since || Date.now()), s.max_age_hours],
  );
  for (const row of rows) {
    let d;
    try {
      d = await decide(row, s);
    } catch (err) {
      console.error(`[thank-you] email ${row.id}:`, err.message);
      continue; // e.g. Graph unreachable: looked at again next run
    }
    const status = d.ok ? "waiting" : "skipped";
    const res = await query(
      `INSERT IGNORE INTO auto_replies
         (inbound_email_id, request_id, to_name, to_address, subject, status, reason, with_brochures, brochure_reason, mode, done_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.request_id, row.from_name, lower(row.from_address), row.subject, status,
        d.reason || null, d.brochures?.isNew ? 1 : 0, d.brochures?.why || null, s.thank_you_mode,
        d.ok ? null : new Date(),
      ],
    );
    counts[status] = (counts[status] || 0) + 1;
    if (!d.ok) {
      await logOnEnquiry(row.request_id, `No thank-you email: ${d.reason}`);
      continue;
    }
    if (s.thank_you_mode === "auto" && res.insertId) {
      const [reply] = await query("SELECT * FROM auto_replies WHERE id = ?", [res.insertId]);
      await sendAuto(reply, s, counts, d.info);
    }
  }

  // Automatic mode: also send what is waiting (queued in "approve" mode, or failed before)
  if (s.thank_you_mode === "auto") {
    const pending = await query(
      `SELECT ar.* FROM auto_replies ar JOIN inbound_emails ie ON ie.id = ar.inbound_email_id
       WHERE (ar.status = 'waiting' OR (ar.status = 'failed' AND ar.attempts < ?))
         AND ie.received_at >= NOW() - INTERVAL ? HOUR
       ORDER BY ar.id LIMIT 20`,
      [MAX_ATTEMPTS, s.max_age_hours],
    );
    for (const reply of pending) await sendAuto(reply, s, counts);
  }
  if (Object.keys(counts).length) console.log("[thank-you]", JSON.stringify(counts));
  return counts;
};

const sendAuto = async (reply, s, counts, info = null) => {
  if ((await sentToday()) >= s.daily_limit) {
    counts.limit = (counts.limit || 0) + 1;
    return; // stays waiting; a person can still send it
  }
  try {
    // Just before sending: has a staff member answered meanwhile?
    const [email] = await query("SELECT conversation_id, received_at FROM inbound_emails WHERE id = ?", [reply.inbound_email_id]);
    if (email && (await staffReplied(email.conversation_id, email.received_at))) {
      await query("UPDATE auto_replies SET status = 'skipped', reason = 'a staff member already replied', done_at = NOW() WHERE id = ?", [reply.id]);
      counts.skipped = (counts.skipped || 0) + 1;
      return;
    }
    await sendOne(reply, { info });
    counts.sent = (counts.sent || 0) + 1;
  } catch (err) {
    console.error(`[thank-you] sending ${reply.id} failed:`, err.message);
    counts.failed = (counts.failed || 0) + 1;
  }
};

//A person clicks Send on the settings page (waiting or failed).
const sendByPerson = async (id, userId) => {
  if (!settings.sendAllowed()) throw fail(400, "This server may not send email (MAILBOX_SEND_ALLOWED is not set). Use the live server.");
  const [reply] = await query("SELECT * FROM auto_replies WHERE id = ?", [id]);
  if (!reply) throw fail(404, "Not found");
  if (!["waiting", "failed"].includes(reply.status)) throw fail(400, `Already ${reply.status}`);
  const [email] = await query("SELECT conversation_id, received_at FROM inbound_emails WHERE id = ?", [reply.inbound_email_id]);
  if (email && (await staffReplied(email.conversation_id, email.received_at))) {
    await query("UPDATE auto_replies SET status = 'skipped', reason = 'a staff member already replied', done_at = NOW() WHERE id = ?", [id]);
    throw fail(409, "A staff member has already replied to this customer, so the thank-you was not sent.");
  }
  await sendOne(reply, { userId });
};

//A person clicks "Don't send".
const skipByPerson = async (id, user) => {
  const res = await query(
    "UPDATE auto_replies SET status = 'skipped', reason = ?, done_at = NOW() WHERE id = ? AND status IN ('waiting', 'failed')",
    [`not sent: ${user.name || "a person"} chose not to send it`, id],
  );
  if (!res.affectedRows) throw fail(400, "Only a waiting or failed thank-you can be skipped");
};

//Preview for the settings page: both versions, filled with a sample.
const preview = (s) => ({
  newCustomer: renderText(s, { name: "Rahul Sharma", subject: "RFQ for vibration test", withBrochures: true }),
  knownCustomer: renderText(s, { name: "Rahul Sharma", subject: "RFQ for vibration test", withBrochures: false }),
});

//Send the current text (new-customer version, with brochures) to one address.
const sendTest = async (toAddress, s) => {
  if (!toAddress) throw fail(400, "Your user has no email address in Lab Bee");
  if (!process.env.RFQ_MAILBOX) throw fail(400, "RFQ_MAILBOX is not set on this server");
  const body = renderText(s, { name: "Rahul Sharma", subject: "RFQ for vibration test (TEST)", withBrochures: true });
  const mime = await buildMime({
    from: process.env.RFQ_MAILBOX,
    to: toAddress,
    subject: "TEST - Lab Bee thank-you email (new customer version)",
    html: `<div style="font-family:Calibri,Arial,sans-serif;font-size:14px">${body.html}</div>`,
    text: body.text,
    attachments: await brochureAttachments(),
  });
  await graph.sendMime(mime);
};

module.exports = {
  FILES_DIR,
  MAX_BROCHURE_BYTES,
  runThankYou,
  sendByPerson,
  skipByPerson,
  preview,
  sendTest,
  activeBrochures,
  // for scripts and tests
  decide,
  renderText,
  greetingName,
  isAutomaticMail,
  newCustomerCheck,
};
