// Function to handle the operations of the Item soft modules:

const { db } = require("./db");
const moment = require("moment");
const { accessOf, salesPeople } = require("./access/accessControl");
const { notify } = require("./FeasibilityAutomation/enquiry/notify");
const quoteLinks = require("./leads/quoteLinks");
const { findLead, openLeadsOf, MENU_KEY: LEADS_MENU } = require("./leads/LeadsAPI");

// Whose quotation it is: the user's id. Quotations from before the id was kept, whose
// name fits no user or more than one, are matched by the name in "Quote Given By".
async function ensureCreatorColumn() {
  const [cols] = await db.promise().query("SHOW COLUMNS FROM bea_quotations_table LIKE 'quote_created_by_id'");
  if (cols.length) return;
  await db.promise().query("ALTER TABLE bea_quotations_table ADD COLUMN quote_created_by_id INT DEFAULT NULL");
  await db.promise().query(`
    UPDATE bea_quotations_table q
    JOIN (SELECT TRIM(name) AS name, MIN(id) AS id FROM labbee_users GROUP BY TRIM(name) HAVING COUNT(*) = 1) u ON u.name = TRIM(q.quote_created_by)
    SET q.quote_created_by_id = u.id`);
}
let creatorColumnReady = null;

// The quotations a user sees, as SQL: those created by the people of salesPeople() (their own,
// their department's or everyone's, as set per department in Users & Access).
// me.sees is set by withSight().
const ownQuotes = ({ sees }) =>
  sees === null
    ? { sql: "", params: [] }
    : {
        sql: " AND (quote_created_by_id IN (?) OR (quote_created_by_id IS NULL AND TRIM(quote_created_by) IN (?)))",
        params: [sees.map((p) => p.id), sees.map((p) => String(p.name || "").trim())],
      };
const withSight = async (me) => {
  await creatorColumnReady;
  return { ...me, sees: await salesPeople(me) };
};

// The quotation, when this user may open it; otherwise answers 404 / 403 and gives null
async function openQuotation(id, me, res) {
  const [[row]] = await db.promise().query("SELECT * FROM bea_quotations_table WHERE id = ?", [id]);
  if (!row) {
    res.status(404).json({ error: "This quotation was not found. It may have been deleted." });
    return null;
  }
  const own = ownQuotes(me);
  const [allowed] = await db.promise().query(`SELECT id FROM bea_quotations_table WHERE id = ?${own.sql}`, [id, ...own.params]);
  if (!allowed.length) {
    res.status(403).json({ error: "This quotation was created by someone else" });
    return null;
  }
  return row;
}

// Who may use the quotations: the logged-in user with the Quotations menu (Administration
// always has it). Their name, not one sent by the browser, is the one saved and notified.
async function quoteUser(req, res) {
  const me = await accessOf(req.session?.user_id);
  if (!me) {
    res.status(401).json({ error: "Please log in again" });
    return null;
  }
  if (!me.isAdmin && !me.menus.includes("quotations")) {
    res.status(403).json({ error: "You don't have access to quotations" });
    return null;
  }
  return withSight(me);
}
// Runs an async route and answers 500 when it throws (an unexpected error, not a crash)
const guarded = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error("Quotation API error:", err);
    if (!res.headersSent && err.status) return res.status(err.status).json({ error: err.message });
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong with the quotation. Try again." });
  }
};

// A copy of every deleted quotation (the whole row), so a deletion can be looked into or undone
async function ensureDeletedTable() {
  await db.promise().query(`
    CREATE TABLE IF NOT EXISTS bea_quotations_deleted (
      id             INT NOT NULL AUTO_INCREMENT,
      quotation_id   INT NOT NULL,
      quotation_ids  VARCHAR(255) DEFAULT NULL,
      quotation_row  LONGTEXT NOT NULL,
      deleted_by     VARCHAR(255) NOT NULL,
      deleted_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_quotation_id (quotation_id)
    )`);
}

// ---- Change log: who created, changed or deleted a quotation, field by field ----------------

async function ensureChangelogTable() {
  await db.promise().query(`
    CREATE TABLE IF NOT EXISTS bea_quotations_changelog (
      id            INT NOT NULL AUTO_INCREMENT,
      quotation_id  INT NOT NULL,
      quotation_ids VARCHAR(255) DEFAULT NULL,
      action_type   VARCHAR(20) NOT NULL,
      table_name    VARCHAR(50) NOT NULL,
      field_name    VARCHAR(255) DEFAULT NULL,
      old_value     TEXT,
      new_value     TEXT,
      changed_by    VARCHAR(255) NOT NULL,
      user_role     VARCHAR(255) DEFAULT NULL,
      changed_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_quotation_id (quotation_id)
    )`);
}

// The quotation's own fields: [column, label]
const LOGGED_FIELDS = [
  ["quotation_ids", "Quotation ID"],
  ["company_name", "Company Name"],
  ["company_address", "Company Address"],
  ["customer_id", "Company ID"],
  ["kind_attention", "Contact Person"],
  ["customer_email", "Customer Email"],
  ["customer_contact_number", "Contact Number"],
  ["customer_referance", "Customer Reference"],
  ["quote_given_date", "Quote Given Date"],
  ["project_name", "Project Name"],
  ["quote_category", "Quote Type"],
  ["quote_version", "Version"],
  ["total_amount", "Taxable Amount"],
];
// The fields of a test line: [key, label]
const LINE_FIELDS = [
  ["testDescription", "Test Description"],
  ["sacNo", "SAC No"],
  ["duration", "Duration / Quantity"],
  ["unit", "Unit"],
  ["perUnitCharge", "Per Unit Charge"],
  ["amount", "Amount"],
  ["module_id", "Module"],
];
const shown = (v) => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return moment(v).format("YYYY-MM-DD");
  return String(v).trim();
};
// "12" and "12.00" are the same; text is compared as it is
const same = (a, b) => {
  const x = shown(a);
  const y = shown(b);
  if (x === y) return true;
  return x !== "" && y !== "" && !isNaN(Number(x)) && !isNaN(Number(y)) && Number(x) === Number(y);
};
const linesOf = (tests) => {
  try {
    const l = typeof tests === "string" ? JSON.parse(tests || "[]") : tests;
    return Array.isArray(l) ? l : [];
  } catch (e) {
    return [];
  }
};
const lineText = (l) =>
  [l.testDescription || (l.module_id ? `Module ${l.module_id}` : ""), l.amount !== undefined && l.amount !== "" ? `Amount ${l.amount}` : ""]
    .filter(Boolean)
    .join(", ");

// The changes between the saved row and the new values: [{table_name, field_name, old_value, new_value}]
function quotationChanges(oldRow, newRow) {
  const out = [];
  for (const [col, label] of LOGGED_FIELDS) {
    if (!same(oldRow[col], newRow[col])) out.push({ table_name: "quotation", field_name: label, old_value: shown(oldRow[col]), new_value: shown(newRow[col]) });
  }
  const before = linesOf(oldRow.tests);
  const after = linesOf(newRow.tests);
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const a = before[i];
    const b = after[i];
    if (a && !b) out.push({ table_name: "quotation_lines", field_name: `Line ${i + 1}`, old_value: lineText(a), new_value: "(removed)" });
    else if (!a && b) out.push({ table_name: "quotation_lines", field_name: `Line ${i + 1}`, old_value: "(added)", new_value: lineText(b) });
    else
      for (const [key, label] of LINE_FIELDS) {
        if (!same(a[key], b[key])) out.push({ table_name: "quotation_lines", field_name: `Line ${i + 1}: ${label}`, old_value: shown(a[key]), new_value: shown(b[key]) });
      }
  }
  return out;
}

// Write change log rows (q: db.promise() or a connection in a transaction)
async function logChanges(q, quotation, actionType, changes, me) {
  if (!changes.length) return;
  await q.query(
    "INSERT INTO bea_quotations_changelog (quotation_id, quotation_ids, action_type, table_name, field_name, old_value, new_value, changed_by, user_role) VALUES ?",
    [changes.map((c) => [quotation.id, quotation.quotation_ids, actionType, c.table_name, c.field_name, c.old_value ?? null, c.new_value ?? null, me.user.name, me.role || null])],
  );
}

function mainQuotationsTableAPIs(app) {
  creatorColumnReady = ensureCreatorColumn().catch((err) => console.error("Could not add bea_quotations_table.quote_created_by_id:", err));
  quoteLinks.ensureColumns().catch((err) => console.error("Could not link quotations and leads:", err));
  ensureDeletedTable().catch((err) => console.error("Could not create bea_quotations_deleted:", err));
  ensureChangelogTable().catch((err) => console.error("Could not create bea_quotations_changelog:", err));
  const rolesToNotify = JSON.parse(process.env.USERS_TO_BE_NOTIFY_ABOUT_QUOTATION);

  // Tell those of the roles in the setting who may open the quotation (Administration, and the
  // departments that see it), and the person whose quotation it is.
  const tellAboutQuote = async (message, sender, event, creatorId) => {
    try {
      const [users] = await db.promise().query(
        `SELECT u.id FROM labbee_users u JOIN labbee_departments d ON d.name = u.department
         WHERE u.user_status = 'Enable' AND u.role IN (?)
           AND (d.is_admin = 1 OR d.sales_scope = 'all'
             OR (d.sales_scope = 'department' AND u.department = (SELECT c.department FROM labbee_users c WHERE c.id = ?)))`,
        [rolesToNotify.length ? rolesToNotify : [""], creatorId],
      );
      const userIds = [...new Set([...users.map((u) => u.id), creatorId].filter(Boolean))];
      await notify({ userIds, message, sender, event });
    } catch (err) {
      console.error("Quotation notification failed:", err);
    }
  };

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  // ---- The lead a quotation belongs to (leads/quoteLinks.js) ----

  const leadUser = (me) => {
    if (!me.menus.includes(LEADS_MENU)) throw Object.assign(new Error("You don't have access to Leads & Follow-ups"), { status: 403 });
  };
  const leadOf = (key, me) => {
    leadUser(me);
    const [kind, id] = String(key || "").split("-");
    return findLead(kind, id, me);
  };

  // After a new quotation is saved: put it under its lead, or start a follow-up for it.
  // enquiryId: made from an enquiry's draft (the page then links it to the enquiry itself).
  // The quotation is saved already, so a problem here is only told ({error}).
  const followUpOf = async (quotationId, { leadKey, enquiryId }, me) => {
    if (enquiryId) return null;
    try {
      const [[quotation]] = await db.promise().query("SELECT * FROM bea_quotations_table WHERE id = ?", [quotationId]);
      if (!leadKey) return { created: true, ...(await quoteLinks.leadForQuote(quotation, me)) };
      const { kind, id } = await leadOf(leadKey, me);
      await quoteLinks.linkQuote(quotation, kind, id, me, { isNew: true });
      return { key: leadKey };
    } catch (err) {
      if (!err.status) console.error("Quotation follow-up failed:", err);
      return { error: err.status ? err.message : "The follow-up could not be saved" };
    }
  };

  // Before saving: does this customer have an open lead already?
  app.get("/api/quotations/open-leads", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    if (!me.menus.includes(LEADS_MENU)) return res.json({ leads: [], others: [] });
    const { company, email, phone } = req.query;
    res.json(await openLeadsOf({ company_name: company, email, phone }, me));
  }));

  // Quotations that can be linked to a lead by hand: without one, those of the customer first
  app.get("/api/quotations/without-lead", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const like = `%${String(req.query.q || "").trim().slice(0, 100)}%`;
    const own = ownQuotes(me);
    const [rows] = await db.promise().query(
      `SELECT id, quotation_ids, company_name, total_amount, DATE_FORMAT(quote_given_date, '%Y-%m-%d') AS date FROM bea_quotations_table
       WHERE (lead_kind IS NULL OR (lead_kind = 'manual' AND EXISTS (SELECT 1 FROM sales_leads l WHERE l.id = bea_quotations_table.lead_id AND l.source = ? AND l.status = 'open')))
         AND NOT (lead_kind <=> ? AND lead_id <=> ?) AND (quotation_ids LIKE ? OR company_name LIKE ?)${own.sql}
       ORDER BY LOWER(TRIM(company_name)) = LOWER(TRIM(?)) DESC, quote_given_date DESC, id DESC LIMIT 30`,
      [quoteLinks.QUOTE_SOURCE, ...String(req.query.lead || "-").split("-").slice(0, 2), like, like, ...own.params, String(req.query.company || "")],
    );
    res.json(rows);
  }));

  // Link a quotation to a lead ({lead: "manual-12"}), or take it off ({lead: null})
  app.put("/api/quotations/:id/lead", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    leadUser(me);
    const quotation = await openQuotation(req.params.id, me, res);
    if (!quotation) return;
    if (!req.body?.lead) {
      if (quotation.lead_kind) await leadOf(`${quotation.lead_kind}-${quotation.lead_id}`, me);
      await quoteLinks.unlinkQuote(quotation, me);
      return res.json({ success: true });
    }
    const { kind, id } = await leadOf(req.body.lead, me);
    if (quotation.lead_kind && !(quotation.lead_kind === kind && quotation.lead_id === id)) {
      const [[lead]] = await db.promise().query("SELECT source FROM sales_leads WHERE id = ? AND ? = 'manual'", [quotation.lead_id, quotation.lead_kind]);
      if (lead?.source !== quoteLinks.QUOTE_SOURCE) return res.status(409).json({ error: "This quotation is linked to another lead already" });
    }
    await quoteLinks.linkQuote(quotation, kind, id, me);
    res.json({ success: true });
  }));

  // To store the table data in the 'bea_quotations_table' table:
  app.post("/api/quotation", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const {
      quotationIdString,
      companyName,
      toCompanyAddress,
      selectedDate,
      customerId,
      customerReferance,
      kindAttention,
      customerEmail,
      customerContactNumber,
      projectName,
      quoteCategory,
      quoteVersion,
      taxableAmount,
      totalAmountWords,
      tableData,
      leadKey,
      enquiryId,
    } = req.body;
    // "Quote Given By" and the notification sender: the logged-in user
    const quotationCreatedBy = me.user.name;
    const loggedInUser = me.user.name;

    const sql =
      "INSERT INTO bea_quotations_table(quotation_ids, company_name, company_address, quote_given_date, customer_id, customer_email, customer_contact_number, customer_referance, kind_attention, project_name, quote_category, quote_version, total_amount, total_taxable_amount_in_words, quote_created_by, quote_created_by_id, tests) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)";

    db.query(
      sql,
      [
        quotationIdString,
        companyName,
        toCompanyAddress,
        selectedDate,
        String(customerId || "").toUpperCase(),
        customerEmail,
        customerContactNumber,
        customerReferance,
        kindAttention,
        projectName,
        quoteCategory,
        quoteVersion,
        taxableAmount,
        totalAmountWords,
        quotationCreatedBy,
        me.user.id,
        JSON.stringify(tableData),
      ],
      (error, result) => {
        if (error) {
          // Handle duplicate key error specifically
          if (
            error.code === "ER_DUP_ENTRY" &&
            error.sqlMessage.includes("quotation_ids")
          ) {
            return res.status(409).json({
              error: "Quotation ID already exists. Please try again.",
              code: "DUPLICATE_ID",
            });
          }
          console.error("Quotation create failed:", error);
          return res.status(500).json({ error: "The quotation could not be saved" });
        }

        // change log: the quotation was created (a failed log write does not undo the save)
        logChanges(db.promise(), { id: result.insertId, quotation_ids: quotationIdString }, "CREATE", [
          { table_name: "quotation", field_name: "Quotation", old_value: null, new_value: `${quotationIdString} (${quoteCategory || "no type"}, taxable amount ${taxableAmount ?? 0})` },
        ], me).catch((err) => console.error("Quotation change log (create) failed:", err));

        tellAboutQuote(`New Quotation: ${quotationIdString} created, by ${loggedInUser}`, loggedInUser, "new_quote_created_notification", me.user.id);

        followUpOf(result.insertId, { leadKey, enquiryId }, me).then((follow_up) => res.status(200).json({ ...result, follow_up }));
      }
    );
  }));

  // To fetch the quoatation data from the 'bea_quotations_table' based on the quoatation id:
  app.get("/api/quotation/:id", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const row = await openQuotation(req.params.id, me, res);
    if (row) res.status(200).json([row]);
  }));

  // The change log of a quotation, newest first (kept after a quotation is deleted)
  app.get("/api/quotation/:id/changelog", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, error: "quotationID is missing or invalid" });
    // of a deleted quotation: Administration only
    if (!me.isAdmin && !(await openQuotation(id, me, res))) return;
    const [rows] = await db.promise().query(
      "SELECT id, quotation_ids, action_type, table_name, field_name, old_value, new_value, changed_by, user_role, changed_at FROM bea_quotations_changelog WHERE quotation_id = ? ORDER BY changed_at DESC, id DESC",
      [id],
    );
    res.json({ success: true, auditTrail: rows });
  }));

  // Delete a quotation: Administration only. The whole row is first copied to
  // bea_quotations_deleted (who and when), and both happen together or not at all.
  app.delete("/api/quotation/:id", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    if (!me.isAdmin) return res.status(403).json({ error: "Only Administration can delete a quotation" });
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "quotationID is missing or invalid" });

    const conn = await db.promise().getConnection();
    try {
      await conn.beginTransaction();
      const [[row]] = await conn.query("SELECT * FROM bea_quotations_table WHERE id = ? FOR UPDATE", [id]);
      if (!row) {
        await conn.rollback();
        return res.status(404).json({ error: "This quotation was not found. It may already be deleted." });
      }
      await conn.query(
        "INSERT INTO bea_quotations_deleted (quotation_id, quotation_ids, quotation_row, deleted_by) VALUES (?, ?, ?, ?)",
        [row.id, row.quotation_ids, JSON.stringify(row), me.user.name],
      );
      await logChanges(conn, row, "DELETE", [
        { table_name: "quotation", field_name: "Quotation", old_value: `${row.quotation_ids} (${row.company_name || ""})`, new_value: "(deleted)" },
      ], me);
      await conn.query("DELETE FROM bea_quotations_table WHERE id = ?", [id]);
      await conn.commit();
      console.log(`Quotation ${row.quotation_ids} (id ${id}) deleted by ${me.user.name}`);
      return res.status(200).json({ deleted: row.quotation_ids });
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }));

  // To update the quoatation data in the 'bea_quotations_table':
  app.post("/api/quotation/:id", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const id = req.params.id;
    if (!id)
      return res
        .status(400)
        .json({ error: "quotationID is missing or invalid" });

    const {
      quotationIdString,
      companyName,
      toCompanyAddress,
      selectedDate,
      customerId,
      customerEmail,
      customerContactNumber,
      customerReferance,
      kindAttention,
      projectName,
      quoteCategory,
      quoteVersion,
      taxableAmount,
      totalAmountWords,
      tableData,
    } = req.body;
    // the notification sender: the logged-in user ("Quote Given By" is not changed by an update)
    const loggedInUser = me.user.name;

    // the quotation as saved, for the change log
    const savedRow = await openQuotation(id, me, res);
    if (!savedRow) return;

    let sql = `UPDATE bea_quotations_table 
                    SET quotation_ids=?, 
                    company_name=?, 
                    company_address=?, 
                    kind_attention=?, 
                    customer_id=?, 
                    customer_email=?, 
                    customer_contact_number=?,
                    customer_referance=?, 
                    quote_given_date=?, 
                    project_name=?,
                    quote_category=?,
                    quote_version=?,
                    total_amount=?,  
                    total_taxable_amount_in_words=?, 
                    tests=? 
                    WHERE id = ?`;

    db.query(
      sql,
      [
        quotationIdString,
        companyName,
        toCompanyAddress,
        kindAttention,
        String(customerId || "").toUpperCase(),
        customerEmail,
        customerContactNumber,
        customerReferance,
        selectedDate,
        projectName,
        quoteCategory,
        quoteVersion,
        taxableAmount,
        totalAmountWords,
        JSON.stringify(tableData),
        id,
      ],
      (error, result) => {
        if (error) {
          if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ error: "Another quotation already has this quotation ID", code: "DUPLICATE_ID" });
          }
          console.error("Quotation update failed:", error);
          return res.status(500).json({ error: "The changes could not be saved" });
        }

        // change log: each field that changed (a failed log write does not undo the save)
        const changes = quotationChanges(savedRow, {
          quotation_ids: quotationIdString,
          company_name: companyName,
          company_address: toCompanyAddress,
          customer_id: String(customerId || "").toUpperCase(),
          kind_attention: kindAttention,
          customer_email: customerEmail,
          customer_contact_number: customerContactNumber,
          customer_referance: customerReferance,
          quote_given_date: selectedDate,
          project_name: projectName,
          quote_category: quoteCategory,
          quote_version: quoteVersion,
          total_amount: taxableAmount,
          tests: tableData,
        });
        logChanges(db.promise(), { id: savedRow.id, quotation_ids: quotationIdString }, "UPDATE", changes, me).catch((err) =>
          console.error("Quotation change log (update) failed:", err),
        );

        tellAboutQuote(`Quotation: ${quotationIdString} updated, by ${loggedInUser}`, loggedInUser, "quote_update_notification", savedRow.quote_created_by_id);
        quoteLinks.quoteChanged(savedRow, { quotation_ids: quotationIdString, total_amount: taxableAmount }).catch((err) => console.error("Enquiry of the quotation not updated:", err));

        return res.status(200).json(result);
      }
    );
  }));

  // To fetch the last saved quotation Id from the table envi_tests_quotes_data table:
  app.get("/api/getLatestQuotationID", guarded(async (req, res) => {
    if (!(await quoteUser(req, res))) return;
    const latestQIdFromETQT =
      "SELECT quotation_ids FROM bea_quotations_table ORDER BY id DESC LIMIT 1 ";
    db.query(latestQIdFromETQT, (error, result) => {
      if (error) {
        console.error("Error fetching the latest quotation ID:", error);
        return res.status(500).json({ error: "Could not read the last quotation number" });
      }
      if (result.length === 0) {
        res.send([
          {
            quotation_ids: "BEA/TS//-000",
          },
        ]);
      } else {
        res.send(result);
      }
    });
  }));

  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  // Excel export of the quotations shown on the dashboard: a date range (from / to), or
  // a year and month (month 1-12); q: search text. Sheets: the quotations, and their test lines.
  app.get("/api/quotations/export", async (req, res) => {
    try {
      const { sendWorkbook } = require("./services/excelExport");
      const user = await accessOf(req.session?.user_id);
      const me = user && (await withSight(user));
      if (!me) return res.status(401).json({ message: "Please log in again" });
      if (!me.isAdmin && !me.menus.includes("quotations")) return res.status(403).json({ message: "You don't have access to quotations" });

      const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
      let from;
      let to;
      if (isDate(req.query.from) && isDate(req.query.to)) {
        from = req.query.from;
        to = req.query.to;
      } else {
        const year = parseInt(req.query.year);
        const month = parseInt(req.query.month); // 1-12, or none for the whole year
        if (!year) return res.status(400).json({ message: "Choose a year / month or a date range" });
        const start = moment({ year, month: month ? month - 1 : 0, day: 1 });
        from = start.format("YYYY-MM-DD");
        to = start.clone().endOf(month ? "month" : "year").format("YYYY-MM-DD");
      }
      const text = String(req.query.q || "").trim().slice(0, 100);
      const like = `%${text}%`;
      const own = ownQuotes(me);
      const [quotes] = await db.promise().query(
        `SELECT bea_quotations_table.*, ${quoteLinks.LEAD_STATUS} AS lead_status FROM bea_quotations_table
         WHERE quote_given_date BETWEEN ? AND ?
           ${text ? "AND (quotation_ids LIKE ? OR company_name LIKE ? OR quote_category LIKE ? OR quote_created_by LIKE ? OR project_name LIKE ? OR kind_attention LIKE ?)" : ""}${own.sql}
         ORDER BY quote_given_date, id`,
        [from, to, ...(text ? Array(6).fill(like) : []), ...own.params],
      );

      // Test lines (stored as JSON in "tests"), one row each with the quotation it belongs to
      const lines = [];
      const quotations = quotes.map((q) => {
        let tests = [];
        try {
          tests = typeof q.tests === "string" ? JSON.parse(q.tests || "[]") : q.tests || [];
        } catch (e) {
          tests = [];
        }
        if (!Array.isArray(tests)) tests = [];
        tests.forEach((t, i) =>
          lines.push({
            quotation_ids: q.quotation_ids,
            company_name: q.company_name,
            quote_given_date: q.quote_given_date,
            quote_category: q.quote_category,
            line: i + 1,
            ...(t && typeof t === "object" ? t : { value: t }),
          }),
        );
        const { tests: _tests, quote_created_by_id: _creator, lead_kind: _kind, lead_id: _lead, lead_status, ...rest } = q;
        return { ...rest, result: { open: "Open", won: "Converted", lost: "Not converted" }[lead_status] || "", test_lines: tests.length };
      });

      await sendWorkbook(res, `Quotations ${from} to ${to}.xlsx`, [
        {
          name: "Summary",
          rows: [
            { item: "From", value: moment(from).format("DD MMM YYYY") },
            { item: "To", value: moment(to).format("DD MMM YYYY") },
            { item: "Search", value: text || "(none)" },
            { item: "Quotations", value: quotations.length },
            { item: "Test lines", value: lines.length },
            { item: "Exported by", value: me.user.name },
            { item: "Exported at", value: moment().format("DD MMM YYYY, HH:mm") },
          ],
        },
        { name: "Quotations", rows: quotations },
        { name: "Test lines", rows: lines },
      ]);
    } catch (error) {
      console.error("Quotations export failed:", error);
      if (!res.headersSent) res.status(500).json({ message: "The export failed" });
    }
  });

  // Fetch the all quotation data from the 'bea_quotations_table' table :
  app.get("/api/getQuotationData", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const own = ownQuotes(me);
    const { year, month } = req.query;
    // Convert month name to month number
    const monthNumber = monthNames.indexOf(month) + 1;

    if (monthNumber === 0 || !year) {
      return res.status(400).json({ error: "Invalid year or month format" });
    }

    const quotesList = `SELECT 
                                id, quotation_ids, company_name, DATE_FORMAT(quote_given_date, '%Y-%m-%d') AS formatted_quote_given_date, quote_category, quote_created_by, ${quoteLinks.LEAD_COLUMNS}
                            FROM 
                                bea_quotations_table
                            WHERE 
                                MONTH(quote_given_date) = ? AND YEAR(quote_given_date) = ?${own.sql}
                            ORDER BY quote_given_date, id
                                `;

    db.query(quotesList, [monthNumber, year, ...own.params], (error, result) => {
      if (error) {
        console.error("Error fetching Quotes data:", error);
        res.status(500).json({ error: "Failed to retrieve Quotes data" });
      } else {
        res.status(200).json(result);
      }
    });
  }));

  // The years and months that have quotations (of this user, or all for Administration)
  app.get("/api/getQuoteDateOptions", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const own = ownQuotes(me);
    const yearsQuery = `
      SELECT DISTINCT YEAR(quote_given_date) as year 
      FROM bea_quotations_table 
      WHERE quote_given_date IS NOT NULL${own.sql}
      ORDER BY year DESC
    `;

    const monthsQuery = `
      SELECT DISTINCT MONTH(quote_given_date) as month,
                     MONTHNAME(quote_given_date) as month_name
      FROM bea_quotations_table 
      WHERE quote_given_date IS NOT NULL${own.sql}
      ORDER BY month ASC
    `;

    // Execute both queries
    db.query(yearsQuery, own.params, (yearError, yearResults) => {
      if (yearError) {
        console.error("Error fetching years:", yearError);
        return res.status(500).json({ error: "Failed to fetch date options" });
      }

      db.query(monthsQuery, own.params, (monthError, monthResults) => {
        if (monthError) {
          console.error("Error fetching months:", monthError);
          return res
            .status(500)
            .json({ error: "Failed to fetch date options" });
        }

        res.status(200).json({
          years: yearResults.map((row) => row.year),
          months: monthResults.map((row) => ({
            value: row.month,
            label: row.month_name,
          })),
        });
      });
    });
  }));

  // 2. Add API to get months for selected year
  app.get("/api/getAvailableQuoteMonthsForYear", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const own = ownQuotes(me);
    const { year } = req.query;

    if (!year) {
      return res.status(400).json({ error: "Year parameter is required" });
    }

    const monthsQuery = `
      SELECT DISTINCT 
        MONTH(quote_given_date) as month_number,
        MONTHNAME(quote_given_date) as month_name
      FROM bea_quotations_table 
      WHERE YEAR(quote_given_date) = ? AND quote_given_date IS NOT NULL${own.sql}
      ORDER BY month_number ASC
    `;

    db.query(monthsQuery, [year, ...own.params], (error, results) => {
      if (error) {
        console.error("Error fetching months for year:", error);
        return res.status(500).json({ error: "Failed to fetch months" });
      }

      const formattedMonths = results.map((row) => ({
        value: row.month_number,
        label: row.month_name,
      }));

      res.status(200).json(formattedMonths);
    });
  }));

  ////////////////////////////////////////////////////

  // Get the Quotations between two date ranges:
  app.get("/api/getQuotesDataBwTwoDates", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const own = ownQuotes(me);
    const { selectedQuoteDateRange } = req.query;

    if (!selectedQuoteDateRange || typeof selectedQuoteDateRange !== "string") {
      return res.status(400).json({ error: "Invalid date range format" });
    }

    const [fromDate, toDate] = selectedQuoteDateRange.split(" - ");

    if (!fromDate || !toDate) {
      return res.status(400).json({ error: "Invalid date range format" });
    }

    const getQTColumns = `
                            SELECT
                                id, quotation_ids, company_name, DATE_FORMAT(quote_given_date, '%Y-%m-%d') AS formatted_quote_given_date, quote_category, quote_created_by, ${quoteLinks.LEAD_COLUMNS}
                            FROM
                                bea_quotations_table
                            WHERE
                                quote_given_date BETWEEN ? AND ?${own.sql}
                        `;

    db.query(getQTColumns, [fromDate, toDate, ...own.params], (error, result) => {
      if (error) {
        return res.status(500).json({
          error:
            "An error occurred while fetching Quotations between the selected date",
        });
      }
      res.send(result);
    });
  }));

  //API to fetch the total monthwise quotations count:
  app.get("/api/getLastSixMonthsQuotesCount", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const own = ownQuotes(me);
    const sqlQuery = `
    SELECT 
      DATE_FORMAT(quote_given_date, '%Y-%b') AS month_year,
      COUNT(*) AS quote_count
    FROM 
        bea_quotations_table
    WHERE
        quote_given_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 MONTH), '%Y-%m-01')${own.sql}
    GROUP BY 
        month_year
    ORDER BY 
        MIN(quote_given_date) ASC
    LIMIT 6
        `;

    db.query(sqlQuery, own.params, (error, result) => {
      if (error) {
        console.error("SQL error:", error.message); // Log the exact SQL error
        return res.status(500).json({
          error: "Error while fetching the monthwise quotes list",
          details: error.message,
        });
      }
      res.send(result);
    });
  }));
}

module.exports = { mainQuotationsTableAPIs, quotationChanges };
