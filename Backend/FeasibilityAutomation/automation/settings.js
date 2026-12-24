// Enquiry automation settings, edited by Administration on the "Enquiry Automation"
// page (EnquiryAutomationAPI.js) instead of in the .env files.
//
// Stored one row per setting in enquiry_automation_settings. A setting nobody has
// saved yet uses its default; the defaults come from the old .env variables, so a
// server behaves as before until someone saves the page.
//
// What stays in .env (per server, never on this page):
//   MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, RFQ_MAILBOX  - Azure app and mailbox
//   AI_PROVIDER, LOCAL_LLM_URL                                 - which AI, and where
//   MAILBOX_SEND_ALLOWED=true  - this server may send email from the mailbox. Set it on
//                                the live server only: dev and live read the same
//                                mailbox, so only one of them may ever reply.

const { db } = require("../../db");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });

const DEFAULT_THANK_YOU_TEXT = `Dear {name},

Thank you for contacting BE Analytic Solutions. We have received your enquiry "{subject}", and our team is reviewing your requirement. We will get back to you shortly.

{brochure}

Regards,
Sales Team
BE Analytic Solutions`;

const DEFAULT_BROCHURE_TEXT =
  "To introduce ourselves, please find our company brochure attached. BE Analytic Solutions is an NABL-accredited laboratory in Bangalore offering environmental and mechanical testing, EMI/EMC testing, reliability engineering, software and training services.";

const int = (v, d) => (Number.isFinite(parseInt(v)) ? parseInt(v) : d);

// Every setting: its default and how a saved value is checked.
// kind: bool | int [min, max] | text [max length] | mode | list (comma separated) | date
const FIELDS = {
  // Reading the mailbox
  intake_enabled: { kind: "bool", def: () => process.env.EMAIL_INTAKE_ENABLED === "true" },
  intake_interval_min: { kind: "int", min: 1, max: 60, def: () => int(process.env.EMAIL_INTAKE_INTERVAL_MIN, 5) },
  first_lookback_h: { kind: "int", min: 1, max: 720, def: () => int(process.env.EMAIL_INTAKE_FIRST_LOOKBACK_H, 24) },
  internal_domains: { kind: "list", def: () => process.env.INTERNAL_DOMAINS || "beanalytic.com" },
  restricted_domains: { kind: "list", def: () => process.env.RESTRICTED_DOMAINS || "" },
  restricted_keywords: { kind: "list", def: () => process.env.RESTRICTED_KEYWORDS || "" },
  // Confidential mails: the lab's own AI reads them without a click (never Claude)
  confidential_auto_ai: { kind: "bool", def: () => false },

  // Thank-you email to every new enquiry
  thank_you_mode: { kind: "mode", values: ["off", "approve", "auto"], def: () => "off" },
  thank_you_text: { kind: "text", max: 5000, def: () => DEFAULT_THANK_YOU_TEXT },
  brochure_text: { kind: "text", max: 2000, def: () => DEFAULT_BROCHURE_TEXT },
  brochure_months: { kind: "int", min: 1, max: 120, def: () => 24 },
  daily_limit: { kind: "int", min: 1, max: 1000, def: () => 100 },
  max_age_hours: { kind: "int", min: 1, max: 168, def: () => 24 },
  test_addresses: { kind: "list", def: () => "" },
  // Set when the thank-you is switched on: mails received before it get nothing
  thank_you_since: { kind: "date", internal: true, def: () => null },
};

let cache = {}; // saved values, by key
let tablesReady = null;

const ensureTables = () => {
  if (!tablesReady) {
    tablesReady = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS enquiry_automation_settings (
          setting_key   VARCHAR(50) NOT NULL,
          setting_value TEXT,
          updated_by    INT DEFAULT NULL,
          updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (setting_key)
        )`);
      // Brochures attached to the thank-you email for new customers
      await query(`
        CREATE TABLE IF NOT EXISTS auto_reply_files (
          id          INT NOT NULL AUTO_INCREMENT,
          file_name   VARCHAR(255) NOT NULL,
          stored_name VARCHAR(255) NOT NULL,
          size        INT NOT NULL,
          active      TINYINT(1) NOT NULL DEFAULT 1,
          sort_order  INT NOT NULL DEFAULT 0,
          uploaded_by INT DEFAULT NULL,
          uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id)
        )`);
      // One row per new enquiry mail the thank-you step looked at
      await query(`
        CREATE TABLE IF NOT EXISTS auto_replies (
          id               INT NOT NULL AUTO_INCREMENT,
          inbound_email_id INT NOT NULL,
          request_id       INT DEFAULT NULL,
          to_name          VARCHAR(500) DEFAULT NULL,
          to_address       VARCHAR(500) DEFAULT NULL,
          subject          VARCHAR(1000) DEFAULT NULL,
          status           VARCHAR(20) NOT NULL, -- waiting | sent | skipped | failed
          reason           VARCHAR(500) DEFAULT NULL,
          with_brochures   TINYINT(1) NOT NULL DEFAULT 0,
          brochure_reason  VARCHAR(255) DEFAULT NULL,
          mode             VARCHAR(20) DEFAULT NULL,
          attempts         INT NOT NULL DEFAULT 0,
          error            TEXT DEFAULT NULL,
          sent_by          INT DEFAULT NULL, -- NULL = sent automatically
          created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          done_at          DATETIME DEFAULT NULL,
          PRIMARY KEY (id),
          UNIQUE KEY uq_auto_reply_email (inbound_email_id),
          KEY idx_auto_reply_to (to_address(191)),
          KEY idx_auto_reply_status (status)
        )`);
    })().catch((err) => {
      tablesReady = null;
      throw err;
    });
  }
  return tablesReady;
};

//Read the saved values from the database into the cache.
const load = async () => {
  await ensureTables();
  const rows = await query("SELECT setting_key, setting_value FROM enquiry_automation_settings");
  const next = {};
  for (const r of rows) {
    if (!FIELDS[r.setting_key]) continue;
    try {
      next[r.setting_key] = JSON.parse(r.setting_value);
    } catch {
      // ignore a broken value: the default is used
    }
  }
  cache = next;
  return current();
};

//All settings (saved value, else default). Synchronous: uses the cache.
const current = () => {
  const out = {};
  for (const [key, f] of Object.entries(FIELDS)) out[key] = key in cache ? cache[key] : f.def();
  return out;
};

const listOf = (value) =>
  String(value || "")
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

const clean = (key, value) => {
  const f = FIELDS[key];
  switch (f.kind) {
    case "bool":
      return value === true || value === "true" || value === 1;
    case "int": {
      const n = parseInt(value);
      if (!Number.isFinite(n) || n < f.min || n > f.max) throw fail(400, `${key.replace(/_/g, " ")}: enter a number from ${f.min} to ${f.max}`);
      return n;
    }
    case "mode":
      if (!f.values.includes(value)) throw fail(400, `${key.replace(/_/g, " ")}: choose ${f.values.join(", ")}`);
      return value;
    case "text": {
      const t = String(value ?? "").replace(/\r\n/g, "\n");
      if (t.length > f.max) throw fail(400, `${key.replace(/_/g, " ")}: at most ${f.max} characters`);
      return t;
    }
    case "list":
      return listOf(value).join(", ");
    default:
      return value;
  }
};

// The words in braces that the thank-you text may use (filled in by thankYou.js renderText)
const PLACEHOLDERS = ["{name}", "{subject}", "{brochure}"];

//Words in braces that would reach the customer as they are, e.g. "{Anil}".
const unknownPlaceholders = (text, allowed = PLACEHOLDERS) =>
  [...new Set(String(text || "").match(/\{[^{}\n]*\}/g) || [])].filter((p) => !allowed.includes(p));

const checkPlaceholders = (s) => {
  const inText = unknownPlaceholders(s.thank_you_text);
  if (inText.length) throw fail(400, `The thank-you text contains ${inText.join(", ")}, which every customer would see as written. Use {name} for the customer's name, {subject} for their subject and {brochure} for the brochure paragraph`);
  const inBrochure = unknownPlaceholders(s.brochure_text, []);
  if (inBrochure.length) throw fail(400, `The paragraph for new customers contains ${inBrochure.join(", ")}: words in braces are not filled in there`);
};

//Save the given settings (only known, editable keys). Returns all settings.
const save = async (patch, userId) => {
  await ensureTables();
  const before = current();
  const changes = {};
  for (const [key, value] of Object.entries(patch || {})) {
    if (!FIELDS[key] || FIELDS[key].internal) continue;
    changes[key] = clean(key, value);
  }
  if (changes.thank_you_text !== undefined && !changes.thank_you_text.trim()) throw fail(400, "The thank-you text can't be empty");
  if (changes.thank_you_text !== undefined || changes.brochure_text !== undefined) checkPlaceholders({ thank_you_text: "", brochure_text: "", ...changes });
  if (changes.internal_domains !== undefined && !changes.internal_domains) throw fail(400, "Enter at least one staff email domain");
  // Switching the thank-you on: only mails received from now on get one
  if (changes.thank_you_mode && changes.thank_you_mode !== "off" && before.thank_you_mode === "off") {
    changes.thank_you_since = new Date().toISOString();
  }
  for (const [key, value] of Object.entries(changes)) {
    await query(
      `INSERT INTO enquiry_automation_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [key, JSON.stringify(value), userId || null],
    );
  }
  return load();
};

//May this server send from the mailbox? (.env, live server only)
const sendAllowed = () => process.env.MAILBOX_SEND_ALLOWED === "true";

module.exports = {
  ensureTables,
  load,
  current,
  save,
  listOf,
  sendAllowed,
  checkPlaceholders,
  DEFAULT_THANK_YOU_TEXT,
  DEFAULT_BROCHURE_TEXT,
};
