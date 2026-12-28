// The daily work of Leads & Follow-ups: how much waits for a person (the badge on the menu
// item) and the reminder each person gets once every morning.

const { db } = require("../db");
const access = require("../access/accessControl");
const workflow = require("../FeasibilityAutomation/enquiry/workflow");
const { notify } = require("../FeasibilityAutomation/enquiry/notify");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

const MENU_KEY = "sales_leads";
const SALES = ["Accounts", "Marketing"];
const REMIND_FROM_HOUR = 9; // lab time; a server started later in the day reminds then
const REMIND_UNTIL_HOUR = 18;
const CHECK_EVERY_MS = 10 * 60 * 1000;

// The lab's date and hour, whatever the server's time zone is
const labTime = (when = new Date()) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" })
      .formatToParts(when)
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), sunday: p.weekday === "Sun" };
};
const labToday = () => labTime().day;

// SQL: who handles an enquiry for sales (needs the joins of ENQUIRY_OWNER_JOINS; its ? is SALES)
const ENQUIRY_OWNER_JOINS = `
  LEFT JOIN labbee_users w ON w.id = fr.owner_id AND w.department IN (?)
  LEFT JOIN labbee_users lo ON lo.id = COALESCE(fr.lead_owner_id, w.id)`;

/**
 * Open leads that wait for this person today, and the new enquiries nobody handles yet.
 * @returns {Promise<{overdue: number, today: number, no_date: number, due: number, unassigned: number, unassigned_week: number}>}
 */
async function workOf(me) {
  const today = labToday();
  const seen = access.enquiryFilter(me, "fr");
  const [mine, [free]] = await Promise.all([
    query(
      `SELECT DATE_FORMAT(next_followup_at, '%Y-%m-%d') AS next_date FROM sales_leads
       WHERE status = 'open' AND deleted_at IS NULL AND owner_id = ?
       UNION ALL
       SELECT DATE_FORMAT(fr.next_followup_at, '%Y-%m-%d') FROM feasibility_requests fr ${ENQUIRY_OWNER_JOINS}
       WHERE fr.stage IN (?) AND lo.id = ?${seen.sql}`,
      [me.user.id, SALES, workflow.OPEN_STAGES, me.user.id, ...seen.params],
    ),
    query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(fr.created_at >= NOW() - INTERVAL 7 DAY), 0) AS this_week FROM feasibility_requests fr ${ENQUIRY_OWNER_JOINS} WHERE fr.stage IN (?) AND lo.id IS NULL${seen.sql}`,
      [SALES, workflow.OPEN_STAGES, ...seen.params],
    ),
  ]);
  const count = (test) => mine.filter((l) => test(l.next_date)).length;
  const work = { overdue: count((d) => d && d < today), today: count((d) => d === today), no_date: count((d) => !d) };
  return { ...work, due: work.overdue + work.today + work.no_date, unassigned: free.n, unassigned_week: Number(free.this_week) };
}

const reminderText = (w) =>
  [
    w.due &&
      `${w.due} lead${w.due > 1 ? "s" : ""} to follow up today (${[
        w.overdue && `${w.overdue} overdue`,
        w.today && `${w.today} due today`,
        w.no_date && `${w.no_date} without a date`,
      ]
        .filter(Boolean)
        .join(", ")})`,
    // only the last 7 days: a backlog of old enquiries should not be announced every morning
    w.unassigned_week && `${w.unassigned_week} new enquir${w.unassigned_week > 1 ? "ies" : "y"} of the last 7 days nobody has taken yet`,
  ]
    .filter(Boolean)
    .join(". ");

async function ensureReminderTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS sales_lead_reminders (
      day     DATE NOT NULL,
      user_id INT NOT NULL,
      PRIMARY KEY (day, user_id)
    )`);
}

/** Remind everyone who has work and was not reminded today. Returns how many were told. */
async function remindNow(day = labToday()) {
  // Marketing and Accounts, and whoever else handles an open lead
  const users = await query(
    `SELECT id, department FROM labbee_users WHERE user_status = 'Enable' AND (department IN (?)
       OR id IN (SELECT owner_id FROM sales_leads WHERE status = 'open' AND deleted_at IS NULL AND owner_id IS NOT NULL)
       OR id IN (SELECT lead_owner_id FROM feasibility_requests WHERE lead_owner_id IS NOT NULL))`,
    [SALES],
  );
  let told = 0;
  for (const u of users) {
    const me = await access.accessOf(u.id);
    if (!me?.menus.includes(MENU_KEY)) continue;
    const work = await workOf(me);
    if (!SALES.includes(u.department)) work.unassigned_week = 0; // the sales teams take new enquiries
    const message = reminderText(work);
    if (!message) continue;
    // The row makes it once a day, also after a restart
    const saved = await query("INSERT IGNORE INTO sales_lead_reminders (day, user_id) VALUES (?, ?)", [day, u.id]);
    if (!saved.affectedRows) continue;
    await notify({ userIds: [u.id], message, link: "/sales_leads", event: "lead_notification" });
    told++;
  }
  return told;
}

function startReminders() {
  const check = async () => {
    const { hour, sunday } = labTime();
    if (sunday || hour < REMIND_FROM_HOUR || hour >= REMIND_UNTIL_HOUR) return;
    await remindNow().catch((err) => console.error("Lead reminders:", err.message));
  };
  ensureReminderTable()
    .then(() => {
      check();
      setInterval(check, CHECK_EVERY_MS);
    })
    .catch((err) => console.error("sales_lead_reminders table:", err.message));
}

module.exports = { MENU_KEY, SALES, ENQUIRY_OWNER_JOINS, labToday, workOf, reminderText, remindNow, startReminders };
