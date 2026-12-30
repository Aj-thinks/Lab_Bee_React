// The link between a quotation (bea_quotations_table) and its lead. A quotation belongs to
// one lead (lead_kind "manual" or "email" + lead_id); a lead can have several quotations.
// The result is never copied to the quotation: it is read from the lead (LEAD_STATUS).
//
// A new quotation without a lead gets one by itself (source "Quotation"), so that every
// quotation is followed up. Quotations from before this stay without one, unless linked by hand.
// The routes are in BEAQuotationsTable.js; who may use a lead is decided there with findLead().

const { db } = require("../db");
const workflow = require("../FeasibilityAutomation/enquiry/workflow");
const { labToday, SALES } = require("./leadReminders");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

const QUOTE_SOURCE = "Quotation"; // sales_leads.source of a lead made from a quotation
const FOLLOW_UP_DAYS = 3; // working days after the quotation was made

async function ensureColumns() {
  const cols = await query("SHOW COLUMNS FROM bea_quotations_table LIKE 'lead_kind'");
  if (cols.length) return;
  await query("ALTER TABLE bea_quotations_table ADD COLUMN lead_kind VARCHAR(10) DEFAULT NULL, ADD COLUMN lead_id INT DEFAULT NULL, ADD INDEX idx_quotation_lead (lead_kind, lead_id)");
  // once: the quotations already named on an enquiry
  await query("UPDATE bea_quotations_table q JOIN feasibility_requests fr ON fr.quotation_ref = q.quotation_ids SET q.lead_kind = 'email', q.lead_id = fr.id");
}

// SQL for a query on bea_quotations_table: open | won | lost, or NULL without a lead
const CLOSED = Object.keys(workflow.STAGES).filter((s) => workflow.STAGES[s].closed && s !== "won");
const LEAD_STATUS = `(CASE bea_quotations_table.lead_kind
  WHEN 'manual' THEN (SELECT l.status FROM sales_leads l WHERE l.id = bea_quotations_table.lead_id AND l.deleted_at IS NULL)
  WHEN 'email' THEN (SELECT IF(fr.stage = 'won', 'won', IF(fr.stage IN (${CLOSED.map((s) => `'${s}'`).join(",")}), 'lost', 'open')) FROM feasibility_requests fr WHERE fr.id = bea_quotations_table.lead_id)
  END)`;
const LEAD_COLUMNS = `${LEAD_STATUS} AS lead_status, CONCAT(bea_quotations_table.lead_kind, '-', bea_quotations_table.lead_id) AS lead_key`;

const valueOf = (q) => {
  const n = parseFloat(q.total_amount);
  return Number.isFinite(n) ? n : null;
};

/** The quotations of every lead: Map of lead key -> [{id, number, date, value}], oldest first */
async function quotesByLead() {
  const rows = await query(
    "SELECT id, quotation_ids, total_amount, lead_kind, lead_id, DATE_FORMAT(quote_given_date, '%Y-%m-%d') AS date FROM bea_quotations_table WHERE lead_kind IS NOT NULL ORDER BY quote_given_date, id",
  );
  const map = new Map();
  for (const q of rows) {
    const key = `${q.lead_kind}-${q.lead_id}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ id: q.id, number: q.quotation_ids, date: q.date, value: valueOf(q) });
  }
  return map;
}

const log = (kind, id, action, userId, quotation) => {
  const data = { quotation_ref: quotation.quotation_ids, quote_value: valueOf(quotation) };
  return kind === "email"
    ? workflow.logEvent(id, action, { userId, note: null, data })
    : query("INSERT INTO sales_lead_events (lead_id, action, user_id, data) VALUES (?, ?, ?, ?)", [id, action, userId, JSON.stringify(data)]);
};

const nextFollowUp = () => workflow.addWorkingDays(new Date(`${labToday()}T12:00:00`), FOLLOW_UP_DAYS);

// A lead that was made for this quotation and never worked on: it goes when the quotation
// moves to its real lead, so that the customer is not followed up twice
async function dropUnusedLead(quotation, userId) {
  if (quotation.lead_kind !== "manual") return;
  const [lead] = await query(
    `SELECT l.id FROM sales_leads l WHERE l.id = ? AND l.source = ? AND l.status = 'open' AND l.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM sales_lead_events e WHERE e.lead_id = l.id AND e.action NOT IN ('created', 'quotation_saved'))
       AND NOT EXISTS (SELECT 1 FROM bea_quotations_table q WHERE q.lead_kind = 'manual' AND q.lead_id = l.id)`,
    [quotation.lead_id, QUOTE_SOURCE],
  );
  if (!lead) return;
  await query("UPDATE sales_leads SET deleted_at = NOW(), deleted_by = ? WHERE id = ?", [userId, lead.id]);
  await query("INSERT INTO sales_lead_events (lead_id, action, user_id, note) VALUES (?, 'deleted', ?, ?)", [lead.id, userId, "Its quotation was moved to another lead"]);
}

/**
 * Put a quotation under a lead (the caller has checked that both may be used).
 * me: {user}; isNew: just made, so the next follow-up is set unless a later one is planned
 */
async function linkQuote(quotation, kind, leadId, me, { isNew = false } = {}) {
  if (quotation.lead_kind === kind && quotation.lead_id === leadId) return;
  await query("UPDATE bea_quotations_table SET lead_kind = ?, lead_id = ? WHERE id = ?", [kind, leadId, quotation.id]);
  await dropUnusedLead(quotation, me.user.id);
  const next = isNew ? nextFollowUp() : null;
  if (kind === "email") {
    // the first sales person to act handles the enquiry, as with the other lead actions
    await query(
      `UPDATE feasibility_requests SET quotation_ref = ?, quote_value = ?${SALES.includes(me.department) ? ", lead_owner_id = COALESCE(lead_owner_id, ?)" : ""} WHERE id = ?`,
      [quotation.quotation_ids, valueOf(quotation), ...(SALES.includes(me.department) ? [me.user.id] : []), leadId],
    );
    if (next) await query("UPDATE feasibility_requests SET next_followup_at = ? WHERE id = ? AND (next_followup_at IS NULL OR next_followup_at <= ?)", [next, leadId, labToday()]);
  } else if (next) {
    await query("UPDATE sales_leads SET next_followup_at = ? WHERE id = ? AND status = 'open' AND (next_followup_at IS NULL OR next_followup_at <= ?)", [next, leadId, labToday()]);
  }
  await log(kind, leadId, "quotation_saved", me.user.id, quotation);
}

/** Take a quotation off its lead (linked by mistake) */
async function unlinkQuote(quotation, me) {
  if (!quotation.lead_kind) return;
  await query("UPDATE bea_quotations_table SET lead_kind = NULL, lead_id = NULL WHERE id = ?", [quotation.id]);
  if (quotation.lead_kind === "email") await query("UPDATE feasibility_requests SET quotation_ref = NULL, quote_value = NULL WHERE id = ? AND quotation_ref = ?", [quotation.lead_id, quotation.quotation_ids]);
  await log(quotation.lead_kind, quotation.lead_id, "quotation_removed", me.user.id, quotation);
}

/** A new quotation without a lead: start its follow-up, with the person who made it. Gives {key, next} */
async function leadForQuote(quotation, me) {
  const next = nextFollowUp();
  const cut = (v, n) => String(v ?? "").trim().slice(0, n) || null;
  const { insertId } = await query("INSERT INTO sales_leads SET ?", [
    {
      company_name: cut(quotation.company_name, 255),
      contact_person: cut(quotation.kind_attention, 255),
      phone: cut(quotation.customer_contact_number, 50),
      email: cut(quotation.customer_email, 255),
      requirement: cut([quotation.quote_category, quotation.project_name].filter(Boolean).join(": "), 2000),
      source: QUOTE_SOURCE,
      next_followup_at: next,
      owner_id: me.user.id,
      created_by: me.user.id,
    },
  ]);
  await query("INSERT INTO sales_lead_events (lead_id, action, user_id) VALUES (?, 'created', ?)", [insertId, me.user.id]);
  await query("UPDATE bea_quotations_table SET lead_kind = 'manual', lead_id = ? WHERE id = ?", [insertId, quotation.id]);
  await log("manual", insertId, "quotation_saved", me.user.id, quotation);
  return { key: `manual-${insertId}`, next };
}

/** An enquiry was given a quotation number (Enquiries page): the quotation belongs to it */
async function linkToEnquiry(quotationIds, requestId, userId) {
  const [q] = await query("SELECT * FROM bea_quotations_table WHERE quotation_ids = ?", [String(quotationIds || "").trim()]);
  if (!q || (q.lead_kind === "email" && q.lead_id === requestId)) return;
  if (q.lead_kind) {
    // only from a lead that was made for it; a link made by a person stays
    const [lead] = await query("SELECT source FROM sales_leads WHERE id = ?", [q.lead_id]);
    if (q.lead_kind !== "manual" || lead?.source !== QUOTE_SOURCE) return;
  }
  await query("UPDATE bea_quotations_table SET lead_kind = 'email', lead_id = ? WHERE id = ?", [requestId, q.id]);
  await dropUnusedLead(q, userId);
}

/** A quotation was corrected: the enquiry keeps the same number and value */
async function quoteChanged(before, after) {
  if (before.lead_kind !== "email") return;
  await query("UPDATE feasibility_requests SET quotation_ref = ?, quote_value = ? WHERE id = ? AND quotation_ref = ?", [after.quotation_ids, valueOf(after), before.lead_id, before.quotation_ids]);
}

module.exports = { QUOTE_SOURCE, LEAD_STATUS, LEAD_COLUMNS, ensureColumns, quotesByLead, linkQuote, unlinkQuote, leadForQuote, linkToEnquiry, quoteChanged };
