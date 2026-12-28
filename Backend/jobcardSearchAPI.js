const { db } = require("./db");
const { accessOf } = require("./access/accessControl");

// Job card search on the TS1 and TS2 (EMI) dashboards: the job cards opened in the period the
// dashboard shows (from / to: its month or date range), in one chosen field or in all of them.
// Every word typed must be found ("mistral vibration": the company and a test), and a chamber
// number matches with and without its zero (VIB-1, VIB-01). When nothing in the period matches,
// the answer names the other months that have it.
// Returns the same columns as the month lists.

const like = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// field -> SQL conditions (each uses one "?" for the LIKE text)
const LABS = {
  ts1: {
    select: `SELECT j.id, j.jc_number, DATE_FORMAT(j.jc_open_date, '%d-%m-%Y') AS jc_open_date, j.company_name, j.jc_status,
                    DATE_FORMAT(j.jc_closed_date, '%d-%m-%Y') AS jc_closed_date, j.last_updated_by, j.jc_owner, j.jc_support_staff
             FROM bea_jobcards j`,
    table: "bea_jobcards",
    where: "j.jc_category = 'TS1'",
    openDate: "j.jc_open_date",
    order: "j.jc_open_date DESC, j.id DESC",
    fields: {
      jc: ["j.jc_number LIKE ?"],
      company: ["j.company_name LIKE ?"],
      customer: ["j.customer_name LIKE ?", "j.customer_email LIKE ?"],
      project: ["j.project_name LIKE ?"],
      eut: [
        `EXISTS (SELECT 1 FROM eut_details e WHERE e.jc_number = j.jc_number AND
           (e.nomenclature LIKE ? OR e.eutDescription LIKE ? OR e.partNo LIKE ? OR e.modelNo LIKE ? OR e.serialNo LIKE ?))`,
      ],
      test: [
        "EXISTS (SELECT 1 FROM jc_tests t WHERE t.jc_number = j.jc_number AND (t.test LIKE ? OR t.testStandard LIKE ?))",
        "EXISTS (SELECT 1 FROM tests_details d WHERE d.jc_number = j.jc_number AND (d.testName LIKE ? OR d.standard LIKE ?))",
      ],
      chamber: ["EXISTS (SELECT 1 FROM tests_details c WHERE c.jc_number = j.jc_number AND c.testChamber LIKE ?)"],
      srf: ["j.srf_number LIKE ?", "j.po_number LIKE ?", "j.dcform_number LIKE ?"],
      owner: ["j.jc_owner LIKE ?", "j.jc_support_staff LIKE ?"],
      report: ["EXISTS (SELECT 1 FROM tests_details r WHERE r.jc_number = j.jc_number AND r.reportNumber LIKE ?)"],
    },
  },
  ts2: {
    select: `SELECT j.id, j.jcNumber, DATE_FORMAT(j.jcOpenDate, '%d-%m-%Y') AS jcOpenDate, j.companyName, j.jcStatus,
                    DATE_FORMAT(j.jcClosedDate, '%d-%m-%Y') AS jcClosedDate, j.lastUpdatedBy
             FROM emi_jobcards j`,
    table: "emi_jobcards",
    where: "1 = 1",
    openDate: "j.jcOpenDate",
    order: "j.jcOpenDate DESC, j.id DESC",
    fields: {
      jc: ["j.jcNumber LIKE ?"],
      company: ["j.companyName LIKE ?"],
      customer: ["j.customerName LIKE ?", "j.customerEmail LIKE ?"],
      project: ["j.projectName LIKE ?"],
      eut: [
        `EXISTS (SELECT 1 FROM emi_eut_table e WHERE e.jcNumber = j.jcNumber AND
           (e.eutName LIKE ? OR e.eutPartNumber LIKE ? OR e.eutModelNumber LIKE ? OR e.eutSerialNumber LIKE ?))`,
        "EXISTS (SELECT 1 FROM emi_tests_details_table d WHERE d.jcNumber = j.jcNumber AND (d.eutName LIKE ? OR d.eutSerialNumber LIKE ?))",
      ],
      test: [
        "EXISTS (SELECT 1 FROM emi_tests_table t WHERE t.jcNumber = j.jcNumber AND (t.testName LIKE ? OR t.testStandard LIKE ?))",
        "EXISTS (SELECT 1 FROM emi_tests_details_table d WHERE d.jcNumber = j.jcNumber AND (d.testName LIKE ? OR d.testStandard LIKE ?))",
      ],
      // EMI: the chamber / test machine used for each test
      chamber: ["EXISTS (SELECT 1 FROM emi_tests_details_table c WHERE c.jcNumber = j.jcNumber AND c.testMachine LIKE ?)"],
      srf: ["j.srfNumber LIKE ?", "j.poNumber LIKE ?", "j.quoteNumber LIKE ?", "j.rfqNumber LIKE ?", "j.slotBookingId LIKE ?"],
      owner: ["j.jcIncharge LIKE ?", "j.jcSupportStaff LIKE ?"],
      report: ["EXISTS (SELECT 1 FROM emi_tests_details_table r WHERE r.jcNumber = j.jcNumber AND r.reportNumber LIKE ?)"],
    },
  },
};

const MAX_ROWS = 300;

// "VIB-1" / "VIB 01" -> the ways the number is written
const chamberSpellings = (word) => {
  const m = /^([a-z]+)[\s-]*0*([1-9]\d?)$/i.exec(word);
  return m ? [word, ...["-", " ", ""].flatMap((s) => [`${m[1]}${s}${m[2]}`, `${m[1]}${s}${m[2].padStart(2, "0")}`])] : [word];
};

/** The SQL condition and its values for the text typed: every word, in any of the fields */
function searchCondition(spec, fieldName, text) {
  const fields = spec.fields[fieldName] ? [fieldName] : Object.keys(spec.fields);
  const params = [];
  const words = text.split(/\s+/).filter(Boolean).map((word) => {
    const any = [];
    for (const f of fields)
      for (const c of spec.fields[f])
        for (const spelling of f === "chamber" ? [...new Set(chamberSpellings(word))] : [word]) {
          any.push(c);
          for (let i = 0; i < (c.match(/\?/g) || []).length; i++) params.push(like(spelling));
        }
    return `(${any.join(" OR ")})`;
  });
  return { sql: words.join(" AND "), params };
}

function jobcardSearchAPIs(app) {
  app.get("/api/jobcards/search", async (req, res) => {
    try {
      const access = await accessOf(req.session?.user_id);
      if (!access) return res.status(401).json({ message: "Please log in again" });
      const spec = LABS[req.query.lab];
      if (!spec) return res.status(400).json({ message: "Which job cards?" });
      const q = String(req.query.q || "").trim().slice(0, 100);
      if (q.length < 2) return res.json({ rows: [], more: false });
      // the period shown on the dashboard (open date, both days included)
      const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
      const { from, to } = req.query;
      if (!isDay(from) || !isDay(to) || from > to) return res.status(400).json({ message: "Pick a month or a date range to search in" });
      const { sql, params } = searchCondition(spec, req.query.field, q);
      const inPeriod = `${spec.openDate} >= ? AND ${spec.openDate} < DATE_ADD(?, INTERVAL 1 DAY)`;
      const [rows] = await db
        .promise()
        .query(`${spec.select} WHERE ${spec.where} AND ${inPeriod} AND ${sql} ORDER BY ${spec.order} LIMIT ${MAX_ROWS + 1}`, [from, to, ...params]);
      // Nothing here: the latest months that have it
      const [elsewhere] = rows.length
        ? [[]]
        : await db.promise().query(
            `SELECT YEAR(${spec.openDate}) AS year, MONTH(${spec.openDate}) AS month, COUNT(*) AS n FROM ${spec.table} j
             WHERE ${spec.where} AND ${spec.openDate} IS NOT NULL AND ${sql} GROUP BY 1, 2 ORDER BY 1 DESC, 2 DESC LIMIT 6`,
            params,
          );
      res.json({ rows: rows.slice(0, MAX_ROWS), more: rows.length > MAX_ROWS, elsewhere });
    } catch (err) {
      console.error("Job card search error:", err);
      res.status(500).json({ message: "Could not search the job cards" });
    }
  });
}

module.exports = { jobcardSearchAPIs };
