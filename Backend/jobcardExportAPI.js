// Excel export of TS1 / TS2 job cards (frontend components/JobcardExportDialog.jsx): the job
// cards picked on the dashboard, with the sheets and columns ticked in the dialog.
//
// Who: a user with the lab's Job Cards menu and the "Export job cards" tick in Users & Access.
// The TS1 EUT and test sheets also need the tick that shows those tables in the job card.

const { db } = require("./db");
const { accessOf } = require("./access/accessControl");
const { sendWorkbook } = require("./services/excelExport");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });
const MAX_JOBCARDS = 5000;

// Per lab: the job card table and its sheets. columns: [column, label]
const LABS = {
  ts1: {
    menu: "ts1_jobcards",
    title: "TS1 job cards",
    table: "bea_jobcards",
    where: "jc_category = 'TS1'",
    number: "jc_number",
    company: "company_name",
    order: "jc_open_date, id",
    sheets: [
      {
        key: "jobcards", label: "Job cards", main: true,
        columns: [
          ["jc_number", "JC number"], ["jc_open_date", "JC open date"], ["jc_status", "JC status"], ["jc_closed_date", "JC closed date"],
          ["company_name", "Company"], ["company_address", "Company address"], ["customer_name", "Customer"], ["customer_email", "Customer email"], ["customer_number", "Customer phone"],
          ["project_name", "Project"], ["srf_number", "SRF number"], ["srf_date", "SRF date"], ["po_number", "PO number"], ["dcform_number", "DC number"],
          ["item_received_date", "Item received date"], ["test_category", "Test category"], ["test_discipline", "Test discipline"], ["type_of_request", "Type of request"],
          ["report_type", "Report type"], ["sample_condition", "Sample condition"], ["test_instructions", "Test instructions"], ["test_witnessed_by", "Test witnessed by"],
          ["jc_owner", "Owner"], ["jc_support_staff", "Support staff"], ["observations", "Observations"], ["jc_created_by", "Created by"], ["last_updated_by", "Last updated by"],
        ],
      },
      {
        key: "eut", label: "EUT details", table: "eut_details", needs: "ts1_jc_test_tables",
        columns: [["nomenclature", "Nomenclature"], ["eutDescription", "Description"], ["qty", "Quantity"], ["partNo", "Part number"], ["modelNo", "Model number"], ["serialNo", "Serial number"]],
      },
      {
        key: "tests", label: "Tests asked for", table: "jc_tests", needs: "ts1_jc_test_tables",
        columns: [["test", "Test"], ["nabl", "NABL"], ["testStandard", "Test standard"], ["testProfile", "Test profile"]],
      },
      {
        key: "performed", label: "Tests performed", table: "tests_details", needs: "ts1_jc_test_tables",
        columns: [
          ["testCategory", "Test category"], ["testName", "Test"], ["testChamber", "Chamber"], ["eutSerialNo", "EUT serial number"], ["standard", "Standard"],
          ["startDate", "Start"], ["endDate", "End"], ["duration", "Duration (hours)"], ["actualTestDuration", "Actual duration"], ["unit", "Unit"],
          ["testStartedBy", "Started by"], ["testEndedBy", "Ended by"], ["startTemp", "Start temperature"], ["startRh", "Start RH"], ["endTemp", "End temperature"], ["endRh", "End RH"],
          ["remarks", "Remarks"], ["testReviewedBy", "Reviewed by"], ["testReportInstructions", "Report delivery status"], ["reportNumber", "Report number"],
          ["preparedBy", "Report prepared by"], ["nablUploaded", "NABL uploaded"], ["reportStatus", "Report status"],
        ],
      },
    ],
  },
  ts2: {
    menu: "ts2_jobcards",
    title: "TS2 job cards",
    table: "emi_jobcards",
    where: "1 = 1",
    number: "jcNumber",
    company: "companyName",
    order: "jcOpenDate, id",
    sheets: [
      {
        key: "jobcards", label: "Job cards", main: true,
        columns: [
          ["jcNumber", "JC number"], ["jcOpenDate", "JC open date"], ["jcStatus", "JC status"], ["jcClosedDate", "JC closed date"],
          ["companyName", "Company"], ["companyAddress", "Company address"], ["customerName", "Customer"], ["customerEmail", "Customer email"], ["customerNumber", "Customer phone"],
          ["projectName", "Project"], ["srfNumber", "SRF number"], ["srfDate", "SRF date"], ["quoteNumber", "Quotation number"], ["poNumber", "PO number"], ["rfqNumber", "RFQ number"],
          ["slotBookingId", "Slot booking ID"], ["slotDuration", "Slot duration"], ["itemReceivedDate", "Item received date"], ["typeOfRequest", "Type of request"],
          ["reportType", "Report type"], ["sampleCondition", "Sample condition"], ["jcIncharge", "Owner"], ["jcSupportStaff", "Support staff"],
          ["observations", "Observations"], ["lastUpdatedBy", "Last updated by"],
        ],
      },
      {
        key: "eut", label: "EUT details", table: "emi_eut_table",
        columns: [["eutName", "EUT"], ["eutQuantity", "Quantity"], ["eutPartNumber", "Part number"], ["eutModelNumber", "Model number"], ["eutSerialNumber", "Serial number"], ["eutUnitPowerRating", "Power rating"]],
      },
      {
        key: "tests", label: "Tests asked for", table: "emi_tests_table",
        columns: [["testName", "Test"], ["testStandard", "Test standard"], ["testProfile", "Test profile"]],
      },
      {
        key: "performed", label: "Tests performed", table: "emi_tests_details_table",
        columns: [
          ["testName", "Test"], ["eutName", "EUT"], ["eutSerialNumber", "EUT serial number"], ["testMachine", "Chamber / machine"], ["testStandard", "Standard"], ["slotDetails", "Slot"],
          ["testStartDateTime", "Start"], ["testEndDateTime", "End"], ["testDuration", "Duration (minutes)"], ["actualTestDuration", "Actual duration"],
          ["testStartedBy", "Started by"], ["testEndedBy", "Ended by"], ["startTemp", "Start temperature"], ["startRh", "Start RH"], ["endTemp", "End temperature"], ["endRh", "End RH"],
          ["observationForm", "Observation form"], ["observationFormStatus", "Observation form status"], ["reportDeliveryStatus", "Report delivery status"],
          ["reportNumber", "Report number"], ["reportPreparedBy", "Report prepared by"], ["reportStatus", "Report status"],
        ],
      },
    ],
  },
};

async function labOf(req, name) {
  const access = await accessOf(req.session?.user_id);
  if (!access) throw fail(401, "Please log in again");
  const lab = Object.hasOwn(LABS, name || "") ? LABS[name] : null;
  if (!lab) throw fail(400, "Which job cards?");
  if (!access.menus.includes(lab.menu) || !access.menus.includes("jc_export")) throw fail(403, "You don't have access to export job cards");
  return { access, lab, sheets: lab.sheets.filter((s) => !s.needs || access.menus.includes(s.needs)) };
}

// Observations may be rich text: keep the words and line breaks
const plain = (v) =>
  typeof v === "string" && /<[a-z][^>]*>/i.test(v)
    ? v
        .replace(/<br\s*\/?>|<\/(p|li|h\d|div)>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&")
        .trim()
    : v;
const plainRow = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, k === "observations" ? plain(v) : v]));

/** body: { lab, ids: [job card ids], sheets: { jobcards: [columns], performed: [columns]... } } */
async function exportJobcards(req, res) {
  const body = req.body || {};
  const { lab, sheets } = await labOf(req, body.lab);
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger))];
  if (!ids.length) throw fail(400, "No job cards to export");
  if (ids.length > MAX_JOBCARDS) throw fail(400, `At most ${MAX_JOBCARDS} job cards at a time`);
  // only columns of the lists above ever reach the SQL
  const wanted = sheets
    .map((s) => ({ ...s, columns: s.columns.filter(([c]) => Array.isArray(body.sheets?.[s.key]) && body.sheets[s.key].includes(c)) }))
    .filter((s) => s.columns.length);
  if (!wanted.length) throw fail(400, "Tick at least one column");

  const from = `FROM ${lab.table} WHERE ${lab.where} AND id IN (?)`;
  const out = [];
  for (const s of wanted) {
    const columns = s.columns.map(([c]) => c);
    const headers = Object.fromEntries(s.columns);
    if (s.main) {
      const rows = await query(`SELECT ${columns.join(", ")} ${from} ORDER BY ${lab.order}`, [ids]);
      out.push({ name: s.label, rows: rows.map(plainRow), columns, headers });
      continue;
    }
    // the other sheets always say which job card and company a row is of
    const rows = await query(
      `SELECT j.${lab.number} AS jc, j.${lab.company} AS company, ${columns.map((c) => `t.${c}`).join(", ")}
       FROM ${s.table} t JOIN (SELECT * ${from}) j ON j.${lab.number} = t.${lab.number}
       ORDER BY ${lab.order.split(", ").map((c) => `j.${c}`).join(", ")}, t.row_order IS NULL, t.row_order, t.id`,
      [ids],
    );
    out.push({ name: s.label, rows, columns: ["jc", "company", ...columns], headers: { jc: "JC number", company: "Company", ...headers } });
  }
  const today = new Date();
  const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  await sendWorkbook(res, `${lab.title} ${day}.xlsx`, out);
}

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error("Job card export error:", err);
    if (!res.headersSent) res.status(err.status || 500).json({ message: err.status ? err.message : "The export failed" });
  }
};

function jobcardExportAPIs(app) {
  // What can be exported: the sheets and columns this user may choose from
  app.get(
    "/api/jobcards/export/options",
    handle(async (req, res) => {
      const { sheets } = await labOf(req, req.query.lab);
      res.json({ sheets: sheets.map(({ key, label, columns }) => ({ key, label, columns: columns.map(([k, l]) => ({ key: k, label: l })) })) });
    }),
  );
  app.post("/api/jobcards/export", handle(exportJobcards));
}

module.exports = { jobcardExportAPIs };
