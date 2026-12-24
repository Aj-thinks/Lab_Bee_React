// Leads & Follow-ups (menu "sales_leads", frontend Leads/LeadsPage.jsx).
//
// One list of two kinds of lead:
//  - "manual": found by Marketing / Accounts (calls, visits, exhibitions...) -> sales_leads
//  - "email":  every enquiry of feasibility_requests (RFQ mailbox or customer portal).
//    Nothing is copied: follow-ups and results of these go through the enquiry workflow
//    (enquiry/workflow.js, lead_* actions), so Enquiries and Leads always agree.
//
// Everyone with the menu sees and works on the leads. The dashboard (/api/leads/dashboard)
// is for Administration only.

const dayjs = require("dayjs");
const { db } = require("../db");
const access = require("../access/accessControl");
const workflow = require("../FeasibilityAutomation/enquiry/workflow");
const { notify } = require("../FeasibilityAutomation/enquiry/notify");
const { leadStats } = require("./leadStats");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message, extra) => Object.assign(new Error(message), { status, extra });

const MENU_KEY = "sales_leads";
const SALES = ["Accounts", "Marketing"];
const SOURCES = ["Phone call", "Reference", "Existing customer", "Visit", "Exhibition / event", "Website", "LinkedIn / social media", "Other"];
const METHODS = ["call", "email", "visit", "other"];
const { LOST_REASONS } = workflow;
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
  if (d.isBefore(dayjs().startOf("day"))) throw fail(400, "The next follow-up date can't be in the past");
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

const leadFields = (body) => {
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
  if (!SOURCES.includes(row.source)) throw fail(400, "Choose where the lead came from");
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

/** Every lead this user may see, newest first (both kinds, the same fields). */
async function loadLeads(me) {
  const seen = access.enquiryFilter(me, "fr");
  const [manual, enquiries, manualUps, enquiryUps] = await Promise.all([
    query(
      `SELECT l.*, DATE_FORMAT(l.next_followup_at, '%Y-%m-%d') AS next_date, o.name AS owner_name, c.name AS created_by_name
       FROM sales_leads l LEFT JOIN labbee_users o ON o.id = l.owner_id LEFT JOIN labbee_users c ON c.id = l.created_by
       WHERE l.deleted_at IS NULL`,
    ),
    query(
      `SELECT fr.id, fr.rfq_number, fr.source, fr.company_name, fr.contact_person, fr.contact_phone, fr.contact_email, fr.email_subject,
              fr.stage, fr.outcome_reason, fr.won_value, fr.quote_value, DATE_FORMAT(fr.next_followup_at, '%Y-%m-%d') AS next_date,
              COALESCE(m.received, fr.created_at) AS received, COALESCE(fr.closed_at, fr.stage_changed_at, fr.updated_at) AS closed,
              lo.id AS owner_id, lo.name AS owner_name
       FROM feasibility_requests fr
       LEFT JOIN (SELECT request_id, MIN(received_at) AS received FROM inbound_emails WHERE request_id IS NOT NULL GROUP BY request_id) m ON m.request_id = fr.id
       LEFT JOIN labbee_users w ON w.id = fr.owner_id AND w.department IN (?)
       LEFT JOIN labbee_users lo ON lo.id = COALESCE(fr.lead_owner_id, w.id)
       WHERE NOT (fr.stage = 'closed' AND COALESCE(fr.outcome_reason, '') IN (?))${seen.sql}`,
      [SALES, NOT_A_LEAD, ...seen.params],
    ),
    followUps("sales_lead_events", "lead_id", "followup"),
    followUps("rfq_events", "request_id", "followup_note"),
  ]);

  const common = (up) => ({ followups: up?.n || 0, last_followup_at: up?.created_at || null, last_note: up?.note?.slice(0, 200) || null });
  const list = [
    ...manual.map((l) => ({
      key: `manual-${l.id}`, kind: "manual", id: l.id, reference: null,
      company: l.company_name, person: l.contact_person, phone: l.phone, email: l.email, requirement: l.requirement,
      source: l.source, received: l.created_at, status: l.status, reason: l.lost_reason,
      value: l.status === "won" ? Number(l.won_value) || 0 : null, closed_at: l.status === "open" ? null : l.closed_at,
      next_date: l.status === "open" ? l.next_date : null, owner_id: l.owner_id, owner_name: l.owner_name,
      created_by: l.created_by, created_by_name: l.created_by_name, ...common(manualUps.get(l.id)),
    })),
    ...enquiries.map((r) => {
      const open = !workflow.STAGES[r.stage]?.closed;
      const status = open ? "open" : r.stage === "won" ? "won" : "lost";
      return {
        key: `email-${r.id}`, kind: "email", id: r.id, reference: workflow.reference(r),
        company: r.company_name, person: r.contact_person, phone: r.contact_phone, email: r.contact_email, requirement: r.email_subject,
        source: r.source === "portal" ? "Customer portal" : "Email enquiry", received: r.received, status, stage: workflow.STAGES[r.stage]?.label || r.stage,
        reason: status !== "lost" ? null : r.stage === "not_feasible" ? "Not feasible" : r.outcome_reason,
        value: status === "won" ? Number(r.won_value ?? r.quote_value) || 0 : null, closed_at: open ? null : r.closed,
        next_date: open ? r.next_date : null, owner_id: r.owner_id, owner_name: r.owner_name,
        created_by: null, created_by_name: null, ...common(enquiryUps.get(r.id)),
      };
    }),
  ];
  return list.sort((a, b) => new Date(b.received) - new Date(a.received));
}

const manualLead = async (id) => {
  const [lead] = await query("SELECT * FROM sales_leads WHERE id = ? AND deleted_at IS NULL", [id]);
  if (!lead) throw fail(404, "Lead not found");
  return lead;
};

// Enquiry events worth showing to sales (the full timeline is on the Enquiries page)
const ENQUIRY_EVENTS = ["created", "customer_email", "need_info", "feasibility_done", "reply_sent", "quote_requested", "quote_sent", "thank_you", "followup_note", "note", "won", "lost", "close", "reopen", "lead_owner"];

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

const nameOf = (lead) => lead.company_name || lead.contact_person;
const tell = (msg) => notify({ ...msg, link: "/sales_leads" }).catch((e) => console.error("lead notify:", e.message));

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
    await tell({ departments: [access.ADMIN_DEPARTMENT], sender: me.user.name, message: `Lead converted: ${nameOf(lead)}` });
  },
  lost: async (lead, me, body) => {
    if (!LOST_REASONS.includes(body.reason)) throw fail(400, "Choose the reason");
    const note = text(body.note, 2000);
    if (!note && ["Other", "Capability"].includes(body.reason)) throw fail(400, "Write a few words about the reason");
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
  ensureTables().catch((err) => console.error("Leads tables:", err.message));

  const route = (fn, { admin = false } = {}) => async (req, res) => {
    try {
      const me = await access.accessOf(req.session?.user_id);
      if (!me) throw fail(401, "Please log in again");
      if (!me.menus.includes(MENU_KEY)) throw fail(403, "You don't have access to Leads & Follow-ups");
      if (admin && !me.isAdmin) throw fail(403, "Only Administration can see the leads dashboard");
      res.json(await fn(req, me));
    } catch (err) {
      if (!err.status) console.error("Leads API error:", err);
      res.status(err.status || 500).json({ error: err.status ? err.message : "Something went wrong", ...(err.extra || {}) });
    }
  };

  // The lead of /:kind/:id; an enquiry must be one this user's department sees
  const target = async (req, me) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw fail(400, "Lead id missing");
    if (req.params.kind === "manual") return { kind: "manual", id, lead: await manualLead(id) };
    if (req.params.kind !== "email") throw fail(404, "Lead not found");
    const [request] = await query("SELECT * FROM feasibility_requests WHERE id = ?", [id]);
    if (!request) throw fail(404, "Enquiry not found");
    if (!access.canSeeEnquiry(request, me)) throw fail(403, "This enquiry is for another department");
    return { kind: "email", id, lead: request };
  };

  app.get("/api/leads", route(async (req, me) => ({ leads: await loadLeads(me), people: await people(), sources: SOURCES, lostReasons: LOST_REASONS })));

  app.get(
    "/api/leads/dashboard",
    route(
      async (req, me) => {
        const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null);
        const [leads, manualUps, enquiryUps, team] = await Promise.all([
          loadLeads(me),
          query("SELECT lead_id AS id, user_id, created_at FROM sales_lead_events WHERE action = 'followup'"),
          query("SELECT request_id AS id, user_id, created_at FROM rfq_events WHERE action = 'followup_note'"),
          query("SELECT id, name, department, user_status = 'Enable' AS active FROM labbee_users"),
        ]);
        const followups = [...manualUps.map((f) => ({ ...f, key: `manual-${f.id}` })), ...enquiryUps.map((f) => ({ ...f, key: `email-${f.id}` }))];
        return leadStats({ leads, followups, team, salesDepartments: SALES, from: day(req.query.from), to: day(req.query.to) });
      },
      { admin: true },
    ),
  );

  app.get("/api/leads/:kind/:id/history", route(async (req, me) => {
    const { kind, id } = await target(req, me);
    return { events: await history(kind, id) };
  }));

  // New lead. A customer who already has an open lead is reported first (409 with the
  // list); sent again with confirm_duplicate it is saved.
  app.post("/api/leads", route(async (req, me) => {
    const body = req.body || {};
    const row = leadFields(body);
    const next = nextDate(body.next_followup_at);
    const owner = await checkOwner(body.owner_id || me.user.id).catch((err) => {
      if (body.owner_id) throw err;
      return me.user; // someone of another department who was given this page
    });
    if (!body.confirm_duplicate) {
      const similar = similarLeads(await loadLeads(me), row);
      if (similar.length) {
        throw fail(409, "There is already an open lead for this customer", {
          similar: similar.slice(0, 5).map((l) => ({ key: l.key, company: l.company, person: l.person, source: l.source, received: l.received, owner_name: l.owner_name })),
        });
      }
    }
    const { insertId } = await query("INSERT INTO sales_leads SET ?", [{ ...row, next_followup_at: next, owner_id: owner.id, created_by: me.user.id }]);
    await logManual(insertId, "created", me.user.id);
    if (owner.id !== me.user.id) await tell({ userIds: [owner.id], sender: me.user.name, message: `New lead for you: ${nameOf(row)}` });
    return { key: `manual-${insertId}` };
  }));

  // Correct a manual lead
  app.put("/api/leads/manual/:id", route(async (req, me) => {
    const lead = await manualLead(Number(req.params.id));
    const row = leadFields(req.body || {});
    await query("UPDATE sales_leads SET ? WHERE id = ?", [row, lead.id]);
    const changed = Object.keys(row).filter((k) => (row[k] || "") !== (lead[k] || ""));
    if (changed.length) await logManual(lead.id, "edited", me.user.id, changed.map((k) => k.replace(/_/g, " ")).join(", "));
    return { success: true };
  }));

  // Added by mistake: hidden, not erased
  app.delete("/api/leads/manual/:id", route(async (req, me) => {
    const lead = await manualLead(Number(req.params.id));
    if (!me.isAdmin && lead.created_by !== me.user.id) throw fail(403, "Only the person who added the lead, or Administration, can delete it");
    await query("UPDATE sales_leads SET deleted_at = NOW(), deleted_by = ? WHERE id = ?", [me.user.id, lead.id]);
    await logManual(lead.id, "deleted", me.user.id);
    return { success: true };
  }));

  // Who handles the lead
  app.put("/api/leads/:kind/:id/owner", route(async (req, me) => {
    const { kind, id, lead } = await target(req, me);
    const owner = await checkOwner(req.body?.owner_id);
    if (kind === "manual") {
      await query("UPDATE sales_leads SET owner_id = ? WHERE id = ?", [owner.id, id]);
      await logManual(id, "owner", me.user.id, owner.name);
    } else {
      await query("UPDATE feasibility_requests SET lead_owner_id = ? WHERE id = ?", [owner.id, id]);
      await workflow.logEvent(id, "lead_owner", { userId: me.user.id, note: owner.name });
    }
    if (owner.id !== me.user.id) await tell({ userIds: [owner.id], sender: me.user.name, message: `Lead given to you: ${nameOf(lead) || workflow.reference(lead)}` });
    return { success: true };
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

module.exports = { leadsAPIs, similarLeads };
