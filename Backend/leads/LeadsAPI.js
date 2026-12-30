// Leads & Follow-ups (menu "sales_leads", frontend Leads/LeadsPage.jsx).
//
// One list of two kinds of lead:
//  - "manual": found by Marketing / Accounts (calls, visits, exhibitions...) -> sales_leads
//  - "email":  every enquiry of feasibility_requests (RFQ mailbox or customer portal).
//    Nothing is copied: follow-ups and results of these go through the enquiry workflow
//    (enquiry/workflow.js, lead_* actions), so Enquiries and Leads always agree.
//
// Who sees what (canSee): the leads a person added or handles, and the open email enquiries
// nobody handles yet, so that someone can take them. Users & Access can widen this per
// department to the leads of the whole department or of everyone (accessControl salesPeople).
// Administration sees every lead, and only Administration the dashboard (/api/leads/dashboard).
//
// Quotations of a lead: quoteLinks.js (the routes to link them are in BEAQuotationsTable.js).
//
// Daily work: the menu badge and the morning reminder are in leadReminders.js.

const dayjs = require("dayjs");
const { db } = require("../db");
const access = require("../access/accessControl");
const workflow = require("../FeasibilityAutomation/enquiry/workflow");
const { notify } = require("../FeasibilityAutomation/enquiry/notify");
const { leadStats } = require("./leadStats");
const { MENU_KEY, SALES, ENQUIRY_OWNER_JOINS, labToday, workOf, startReminders } = require("./leadReminders");

const { QUOTE_SOURCE, quotesByLead } = require("./quoteLinks");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message, extra) => Object.assign(new Error(message), { status, extra });

const SOURCES = ["Phone call", "Reference", "Existing customer", "Visit", "Exhibition / event", "Website", "LinkedIn / social media", "Other"];
const METHODS = ["call", "email", "visit", "other"];
const { LOST_REASONS, CAPABILITY_REASONS, CAPABILITY_GAPS } = workflow;
const NOT_A_LEAD = ["Not an enquiry", "Duplicate"]; // enquiries closed for these are not leads

async function ensureTables() {
  await query(`
    CREATE TABLE IF NOT EXISTS sales_leads (
      id               INT NOT NULL AUTO_INCREMENT,
      company_name     VARCHAR(255) DEFAULT NULL,
      contact_person   VARCHAR(255) DEFAULT NULL,
      phone            VARCHAR(50) DEFAULT NULL,
      email            VARCHAR(255) DEFAULT NULL,
      requirement      VARCHAR(2000) DEFAULT NULL,
      source           VARCHAR(50) NOT NULL,
      status           VARCHAR(10) NOT NULL DEFAULT 'open',
      lost_reason      VARCHAR(50) DEFAULT NULL,
      won_value        DECIMAL(14,2) DEFAULT NULL,
      next_followup_at DATE DEFAULT NULL,
      owner_id         INT DEFAULT NULL,
      created_by       INT NOT NULL,
      created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      closed_at        DATETIME DEFAULT NULL,
      deleted_at       DATETIME DEFAULT NULL,
      deleted_by       INT DEFAULT NULL,
      PRIMARY KEY (id),
      KEY idx_sales_leads_status (status),
      KEY idx_sales_leads_owner (owner_id)
    )`);
  await query(`
    CREATE TABLE IF NOT EXISTS sales_lead_events (
      id         INT NOT NULL AUTO_INCREMENT,
      lead_id    INT NOT NULL,
      action     VARCHAR(20) NOT NULL,
      note       TEXT,
      data       JSON DEFAULT NULL,
      user_id    INT DEFAULT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_lead_events_lead (lead_id),
      KEY idx_lead_events_action (action, created_at)
    )`);
}

// ---- Input ---------------------------------------------------------------------

const text = (v, max) => String(v ?? "").trim().slice(0, max) || null;

const nextDate = (v) => {
  if (!v) return null;
  const d = dayjs(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !d.isValid() || d.format("YYYY-MM-DD") !== v) throw fail(400, "The next follow-up date is not a date");
  if (v < labToday()) throw fail(400, "The next follow-up date can't be in the past");
  return v;
};

const amount = (v) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (!(n >= 0)) throw fail(400, "The order value must be a number");
  return n;
};

const people = () =>
  query("SELECT id, name, department FROM labbee_users WHERE user_status = 'Enable' AND department IN (?) ORDER BY name", [[...SALES, access.ADMIN_DEPARTMENT]]);

const checkOwner = async (id) => {
  const p = (await people()).find((x) => x.id === Number(id));
  if (!p) throw fail(400, "Choose a person of Marketing, Accounts or Administration");
  return p;
};

// kept: the source of a lead made from a quotation can stay when the lead is corrected
const leadFields = (body, kept = null) => {
  const row = {
    company_name: text(body.company_name, 255),
    contact_person: text(body.contact_person, 255),
    phone: text(body.phone, 50),
    email: text(body.email, 255),
    requirement: text(body.requirement, 2000),
    source: body.source,
  };
  if (!row.company_name && !row.contact_person) throw fail(400, "Enter the company or the contact person");
  if (!row.phone && !row.email) throw fail(400, "Enter a phone number or an email address");
  if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) throw fail(400, "The email address is not complete");
  if (!SOURCES.includes(row.source) && !(kept === QUOTE_SOURCE && row.source === kept)) throw fail(400, "Choose where the lead came from");
  return row;
};

// ---- Reading -------------------------------------------------------------------

const logManual = (leadId, action, userId, note = null, data = null) =>
  query("INSERT INTO sales_lead_events (lead_id, action, user_id, note, data) VALUES (?, ?, ?, ?, ?)", [leadId, action, userId, note, data ? JSON.stringify(data) : null]);

// The follow-ups of every lead of one kind: count and the last one
const followUps = async (table, idColumn, action) => {
  const rows = await query(
    `SELECT e.${idColumn} AS lead_id, x.n, e.created_at, e.note
     FROM ${table} e JOIN (SELECT MAX(id) AS last_id, COUNT(*) AS n FROM ${table} WHERE action = ? GROUP BY ${idColumn}) x ON x.last_id = e.id`,
    [action],
  );
  return new Map(rows.map((r) => [r.lead_id, r]));
};

// lead: {kind, owner_id, created_by, status}; me.sees: salesPeople(), set for every route
const canSee = (lead, me) =>
  me.sees === null || me.sees.some((p) => p.id === lead.owner_id || p.id === lead.created_by) || (lead.kind === "email" && lead.status === "open" && !lead.owner_id);

/** Every lead of both kinds, newest first, with the same fields. Give people only what canSee allows. */
async function allLeads(me) {
  const seen = access.enquiryFilter(me, "fr");
  const [manual, enquiries, manualUps, enquiryUps, quotes] = await Promise.all([
    query(
      `SELECT l.*, DATE_FORMAT(l.next_followup_at, '%Y-%m-%d') AS next_date, o.name AS owner_name, c.name AS created_by_name
       FROM sales_leads l LEFT JOIN labbee_users o ON o.id = l.owner_id LEFT JOIN labbee_users c ON c.id = l.created_by
       WHERE l.deleted_at IS NULL`,
    ),
    query(
      `SELECT fr.id, fr.rfq_number, fr.source, fr.company_name, fr.contact_person, fr.contact_phone, fr.contact_email, fr.email_subject,
              fr.stage, fr.feasibility_result, fr.outcome_reason, fr.won_value, fr.quote_value, DATE_FORMAT(fr.next_followup_at, '%Y-%m-%d') AS next_date,
              COALESCE(m.received, fr.created_at) AS received, COALESCE(fr.closed_at, fr.stage_changed_at, fr.updated_at) AS closed,
              lo.id AS owner_id, lo.name AS owner_name
       FROM feasibility_requests fr
       LEFT JOIN (SELECT request_id, MIN(received_at) AS received FROM inbound_emails WHERE request_id IS NOT NULL GROUP BY request_id) m ON m.request_id = fr.id
       ${ENQUIRY_OWNER_JOINS}
       WHERE NOT (fr.stage = 'closed' AND COALESCE(fr.outcome_reason, '') IN (?))${seen.sql}`,
      [SALES, NOT_A_LEAD, ...seen.params],
    ),
    followUps("sales_lead_events", "lead_id", "followup"),
    followUps("rfq_events", "request_id", "followup_note"),
    quotesByLead(),
  ]);

  const common = (up) => ({ followups: up?.n || 0, last_followup_at: up?.created_at || null, last_note: up?.note?.slice(0, 200) || null });
  const list = [
    ...manual.map((l) => ({
      key: `manual-${l.id}`, kind: "manual", id: l.id, reference: null,
      company: l.company_name, person: l.contact_person, phone: l.phone, email: l.email, requirement: l.requirement,
      source: l.source, received: l.created_at, status: l.status, reason: l.lost_reason,
      value: l.status === "won" ? Number(l.won_value) || 0 : null, closed_at: l.status === "open" ? null : l.closed_at,
      next_date: l.status === "open" ? l.next_date : null, owner_id: l.owner_id, owner_name: l.owner_name,
      created_by: l.created_by, created_by_name: l.created_by_name, quotations: quotes.get(`manual-${l.id}`) || [], ...common(manualUps.get(l.id)),
    })),
    ...enquiries.map((r) => {
      const open = !workflow.STAGES[r.stage]?.closed;
      const status = open ? "open" : r.stage === "won" ? "won" : "lost";
      return {
        key: `email-${r.id}`, kind: "email", id: r.id, reference: workflow.reference(r),
        company: r.company_name, person: r.contact_person, phone: r.contact_phone, email: r.contact_email, requirement: r.email_subject,
        source: r.source === "portal" ? "Customer portal" : "Email enquiry", received: r.received, status, stage: workflow.STAGES[r.stage]?.label || r.stage, stage_key: r.stage,
        reason: status !== "lost" ? null : r.stage === "not_feasible" ? "Not feasible" : r.outcome_reason,
        value: status === "won" ? Number(r.won_value ?? r.quote_value) || 0 : null, closed_at: open ? null : r.closed,
        next_date: open ? r.next_date : null, owner_id: r.owner_id, owner_name: r.owner_name,
        created_by: null, created_by_name: null, not_feasible: r.feasibility_result === "not_feasible",
        quotations: quotes.get(`email-${r.id}`) || [], ...common(enquiryUps.get(r.id)),
      };
    }),
  ];
  return list.sort((a, b) => new Date(b.received) - new Date(a.received));
}

const loadLeads = async (me) => (await allLeads(me)).filter((l) => canSee(l, me));

// The search box of the page (the same fields as in frontend Leads/leadHelpers.js)
const matches = (l, search) =>
  [l.company, l.person, l.phone, l.email, l.requirement, l.reference, l.owner_name, l.source, ...l.quotations.map((q) => q.number)].some((v) => String(v || "").toLowerCase().includes(search));

const manualLead = async (id) => {
  const [lead] = await query("SELECT * FROM sales_leads WHERE id = ? AND deleted_at IS NULL", [id]);
  if (!lead) throw fail(404, "Lead not found");
  return lead;
};

// Enquiry events worth showing to sales (the full timeline is on the Enquiries page)
const ENQUIRY_EVENTS = ["created", "customer_email", "need_info", "feasibility_done", "reply_sent", "quote_requested", "quote_sent", "quotation_saved", "quotation_removed", "thank_you", "followup_note", "note", "won", "lost", "close", "reopen", "lead_owner"];

// The lead, when this user may see it (canSee); me.sees: salesPeople()
const findLead = async (kind, leadId, me) => {
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0) throw fail(400, "Lead id missing");
  let lead;
  let owner;
  if (kind === "manual") {
    lead = await manualLead(id);
    owner = lead.owner_id;
    if (!canSee({ ...lead, kind }, me)) throw fail(403, "This lead belongs to someone else");
  } else if (kind === "email") {
    [lead] = await query(`SELECT fr.*, lo.id AS sales_id, lo.name AS sales_name FROM feasibility_requests fr ${ENQUIRY_OWNER_JOINS} WHERE fr.id = ?`, [SALES, id]);
    if (!lead) throw fail(404, "Enquiry not found");
    if (!access.canSeeEnquiry(lead, me)) throw fail(403, "This enquiry is for another department");
    owner = lead.sales_id;
    const status = workflow.STAGES[lead.stage]?.closed ? "closed" : "open";
    if (!canSee({ kind, status, owner_id: owner }, me)) throw fail(403, owner ? `${lead.sales_name} handles this enquiry` : "This enquiry is closed");
  } else throw fail(404, "Lead not found");
  return { kind, id, lead, owner };
};

const history = (kind, id) =>
  kind === "manual"
    ? query(
        "SELECT e.id, e.action, e.note, e.data, e.created_at, u.name AS user_name FROM sales_lead_events e LEFT JOIN labbee_users u ON u.id = e.user_id WHERE e.lead_id = ? ORDER BY e.id DESC",
        [id],
      )
    : query(
        "SELECT e.id, e.action, e.note, e.data, e.created_at, u.name AS user_name FROM rfq_events e LEFT JOIN labbee_users u ON u.id = e.user_id WHERE e.request_id = ? AND e.action IN (?) ORDER BY e.id DESC",
        [id, ENQUIRY_EVENTS],
      );

// Leads that look like the same customer: same email, phone or company, still open
const digits = (s) => String(s || "").replace(/\D/g, "").slice(-10);
const same = (s) => String(s || "").trim().toLowerCase();
const similarLeads = (leads, row) =>
  leads.filter(
    (l) =>
      l.status === "open" &&
      ((row.email && same(row.email) === same(l.email)) ||
        (digits(row.phone).length === 10 && digits(row.phone) === digits(l.phone)) ||
        (row.company_name && same(row.company_name) === same(l.company))),
  );

// ---- Changing manual leads (each guarded, so two people can't both close a lead) -----

/** The open leads of a customer {company_name, email, phone}: those this user sees, and who handles the others */
const openLeadsOf = async (row, me) => {
  const similar = similarLeads(await allLeads(me), row);
  const others = similar.filter((l) => !canSee(l, me));
  return { leads: similar.filter((l) => canSee(l, me)), others: [...new Set(others.map((l) => l.owner_name).filter(Boolean))] };
};

const nameOf = (lead) => lead.company_name || lead.contact_person;
const tell = ({ key, ...msg }) => notify({ ...msg, link: `/sales_leads?open=${key}`, event: "lead_notification" }).catch((e) => console.error("lead notify:", e.message));

const changeOpen = async (id, set) => {
  const res = await query("UPDATE sales_leads SET ? WHERE id = ? AND status = 'open' AND deleted_at IS NULL", [set, id]);
  if (!res.affectedRows) throw fail(409, "This lead is already closed. Refresh the page.");
};

const MANUAL_ACTIONS = {
  followup: async (lead, me, body) => {
    const note = text(body.note, 2000);
    if (!note) throw fail(400, "Write what was discussed");
    const method = METHODS.includes(body.method) ? body.method : "other";
    const next = nextDate(body.next_followup_at);
    await changeOpen(lead.id, { next_followup_at: next, owner_id: lead.owner_id || me.user.id });
    await logManual(lead.id, "followup", me.user.id, note, { method, next_followup_at: next });
  },
  won: async (lead, me, body) => {
    const value = amount(body.won_value);
    await changeOpen(lead.id, { status: "won", won_value: value, next_followup_at: null, closed_at: new Date(), owner_id: lead.owner_id || me.user.id });
    await logManual(lead.id, "won", me.user.id, text(body.note, 2000), { won_value: value });
    await tell({ key: `manual-${lead.id}`, departments: [access.ADMIN_DEPARTMENT], sender: me.user.name, message: `Lead converted: ${nameOf(lead)}` });
  },
  lost: async (lead, me, body) => {
    if (!LOST_REASONS.includes(body.reason)) throw fail(400, "Choose the reason");
    const note = text(body.note, 2000);
    if (!note && ["Other", ...CAPABILITY_GAPS].includes(body.reason)) throw fail(400, "Write a few words about the reason");
    await changeOpen(lead.id, { status: "lost", lost_reason: body.reason, next_followup_at: null, closed_at: new Date(), owner_id: lead.owner_id || me.user.id });
    await logManual(lead.id, "lost", me.user.id, note, { reason: body.reason });
  },
  reopen: async (lead, me, body) => {
    const note = text(body.note, 2000);
    if (!note) throw fail(400, "Write why it is reopened");
    if (lead.status === "open") throw fail(409, "This lead is already open");
    await query("UPDATE sales_leads SET status = 'open', lost_reason = NULL, won_value = NULL, closed_at = NULL WHERE id = ?", [lead.id]);
    await logManual(lead.id, "reopen", me.user.id, note);
  },
};

// The same actions on an email enquiry, as enquiry workflow actions
const ENQUIRY_ACTIONS = { followup: "lead_followup", won: "lead_won", lost: "lead_lost", reopen: "reopen", not_enquiry: "close" };

// ---- Routes ----------------------------------------------------------------------

const leadsAPIs = (app) => {
  ensureTables()
    .then(startReminders)
    .catch((err) => console.error("Leads tables:", err.message));

  const route = (fn, { admin = false } = {}) => async (req, res) => {
    try {
      const me = await access.accessOf(req.session?.user_id);
      if (!me) throw fail(401, "Please log in again");
      if (!me.menus.includes(MENU_KEY)) throw fail(403, "You don't have access to Leads & Follow-ups");
      me.sees = await access.salesPeople(me);
      if (admin && !me.isAdmin) throw fail(403, "Only Administration can see the leads dashboard");
      res.json(await fn(req, me));
    } catch (err) {
      if (!err.status) console.error("Leads API error:", err);
      res.status(err.status || 500).json({ error: err.status ? err.message : "Something went wrong", ...(err.extra || {}) });
    }
  };

  const target = (req, me, kind = req.params.kind) => findLead(kind, req.params.id, me);

  app.get("/api/leads", route(async (req, me) => ({ leads: await loadLeads(me), scope: me.salesScope, people: await people(), sources: SOURCES, lostReasons: LOST_REASONS, capabilityReasons: CAPABILITY_REASONS, capabilityGaps: CAPABILITY_GAPS, today: labToday() })));

  // The badge on the menu item
  app.get("/api/leads/my-count", route((req, me) => workOf(me)));

  app.get(
    "/api/leads/dashboard",
    route(
      async (req, me) => {
        const search = String(req.query.q || "").trim().toLowerCase();
        const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null);
        const [leads, manualUps, enquiryUps, team] = await Promise.all([
          loadLeads(me),
          query("SELECT lead_id AS id, user_id, created_at FROM sales_lead_events WHERE action = 'followup'"),
          query("SELECT request_id AS id, user_id, created_at FROM rfq_events WHERE action = 'followup_note'"),
          query("SELECT id, name, department, user_status = 'Enable' AS active FROM labbee_users"),
        ]);
        const followups = [...manualUps.map((f) => ({ ...f, key: `manual-${f.id}` })), ...enquiryUps.map((f) => ({ ...f, key: `email-${f.id}` }))];
        return leadStats({ leads: search ? leads.filter((l) => matches(l, search)) : leads, followups, team, salesDepartments: SALES, from: day(req.query.from), to: day(req.query.to), today: labToday() });
      },
      { admin: true },
    ),
  );

  app.get("/api/leads/:kind/:id/history", route(async (req, me) => {
    const { kind, id } = await target(req, me);
    return { events: await history(kind, id) };
  }));

  // New lead. A customer who already has an open lead is reported first (409 with the
  // list); sent again with confirm_duplicate it is saved. Of someone else's lead only who
  // handles it is told, so that two people don't call the same customer.
  app.post("/api/leads", route(async (req, me) => {
    const body = req.body || {};
    const row = leadFields(body);
    const next = nextDate(body.next_followup_at);
    const owner = await checkOwner(body.owner_id || me.user.id).catch((err) => {
      if (body.owner_id) throw err;
      return me.user; // someone of another department who was given this page
    });
    if (!body.confirm_duplicate) {
      const similar = similarLeads(await allLeads(me), row);
      if (similar.length) {
        throw fail(409, "There is already an open lead for this customer", {
          similar: similar.slice(0, 5).map((l) =>
            canSee(l, me)
              ? { key: l.key, company: l.company, person: l.person, source: l.source, received: l.received, owner_name: l.owner_name }
              : { key: l.key, other: true, owner_name: l.owner_name },
          ),
        });
      }
    }
    const { insertId } = await query("INSERT INTO sales_leads SET ?", [{ ...row, next_followup_at: next, owner_id: owner.id, created_by: me.user.id }]);
    await logManual(insertId, "created", me.user.id);
    if (owner.id !== me.user.id) await tell({ key: `manual-${insertId}`, userIds: [owner.id], sender: me.user.name, message: `New lead for you: ${nameOf(row)}` });
    return { key: `manual-${insertId}` };
  }));

  // Correct a manual lead
  app.put("/api/leads/manual/:id", route(async (req, me) => {
    const { lead } = await target(req, me, "manual");
    const row = leadFields(req.body || {}, lead.source);
    await query("UPDATE sales_leads SET ? WHERE id = ?", [row, lead.id]);
    const changed = Object.keys(row).filter((k) => (row[k] || "") !== (lead[k] || ""));
    if (changed.length) await logManual(lead.id, "edited", me.user.id, changed.map((k) => k.replace(/_/g, " ")).join(", "));
    return { success: true };
  }));

  // Added by mistake: hidden, not erased
  app.delete("/api/leads/manual/:id", route(async (req, me) => {
    const { lead } = await target(req, me, "manual");
    if (!me.isAdmin && lead.created_by !== me.user.id) throw fail(403, "Only the person who added the lead, or Administration, can delete it");
    await query("UPDATE sales_leads SET deleted_at = NOW(), deleted_by = ? WHERE id = ?", [me.user.id, lead.id]);
    await query("UPDATE bea_quotations_table SET lead_kind = NULL, lead_id = NULL WHERE lead_kind = 'manual' AND lead_id = ?", [lead.id]);
    await logManual(lead.id, "deleted", me.user.id);
    return { success: true };
  }));

  // Who handles the lead
  app.put("/api/leads/:kind/:id/owner", route(async (req, me) => {
    const { kind, id, lead, owner: before } = await target(req, me);
    const owner = await checkOwner(req.body?.owner_id);
    if (owner.id === before) return { success: true, visible: true };
    if (kind === "manual") {
      await query("UPDATE sales_leads SET owner_id = ? WHERE id = ?", [owner.id, id]);
      await logManual(id, "owner", me.user.id, owner.name);
    } else {
      // two people taking the same new enquiry: the first one gets it
      const res = await query("UPDATE feasibility_requests SET lead_owner_id = ? WHERE id = ? AND lead_owner_id <=> ?", [owner.id, id, lead.lead_owner_id]);
      if (!res.affectedRows) throw fail(409, "Someone else has just taken this enquiry. Refresh the page.");
      await workflow.logEvent(id, "lead_owner", { userId: me.user.id, note: owner.name });
    }
    if (owner.id !== me.user.id) await tell({ key: `${kind}-${id}`, userIds: [owner.id], sender: me.user.name, message: `Lead given to you: ${nameOf(lead) || workflow.reference(lead)}` });
    // whether it is still in this person's list
    return { success: true, visible: canSee({ kind, status: "open", owner_id: owner.id, created_by: kind === "manual" ? lead.created_by : null }, me) };
  }));

  // followup | won | lost | reopen | not_enquiry (email leads only)
  app.post("/api/leads/:kind/:id/:action", route(async (req, me) => {
    const { kind, id, lead } = await target(req, me);
    const { action } = req.params;
    const body = req.body || {};
    if (kind === "manual") {
      if (!Object.hasOwn(MANUAL_ACTIONS, action)) throw fail(404, "Unknown action");
      await MANUAL_ACTIONS[action](lead, me, body);
    } else {
      if (!Object.hasOwn(ENQUIRY_ACTIONS, action)) throw fail(404, "Unknown action");
      const fields = action === "not_enquiry" ? { reason: "Not an enquiry", note: body.note } : { ...body, next_followup_at: nextDate(body.next_followup_at) };
      await workflow.applyAction(id, ENQUIRY_ACTIONS[action], me.user.id, fields);
    }
    return { success: true };
  }));
};

module.exports = { leadsAPIs, similarLeads, findLead, openLeadsOf, MENU_KEY };
