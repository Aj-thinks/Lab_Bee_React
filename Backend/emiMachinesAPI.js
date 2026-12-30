// Run hours and utilisation of the TS2 chambers (TS2 > Machine Utilization): the tests of the
// TS2 job cards, and beside them the hours booked in the slot booking.

const { db } = require("./db");
const { accessOf } = require("./access/accessControl");
const { machineFinder, machineUsage, periodOf, firstOf, runOf, typedHours, usageReply, withBookings } = require("./ts1/machines");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

// As in the TS2 slot booking and the job card (frontend EMI/EMISlotBooking.jsx, EMI/StepTwo.js)
const TS2_MACHINES = ["Main Chamber", "CS Lab 1", "CS Lab 2"];
const HOUR = 3600 * 1000;
const time = (v) => (v ? new Date(v).getTime() : NaN);

// A test as machineUsage reads it. The actual duration counts (hours); without one start to end,
// and without an end the planned minutes. An actual duration that is exactly the start to end time
// in minutes ("120" for a test from 2 to 4) was typed in minutes.
function runRow(t) {
  const start = time(t.testStartDateTime);
  const span = (time(t.testEndDateTime) - start) / HOUR;
  let actual = typedHours(t.actualTestDuration);
  if (span > 0 && actual > span && Math.abs(actual - span * 60) < 0.5) actual /= 60;
  const planned = Number(t.testDuration) || 0;
  const end = span > 0 ? t.testEndDateTime : !actual && planned > 0 && start ? new Date(start + planned * 60000) : null;
  return { id: t.id, jc: t.jcNumber, test: t.testName, startDate: t.testStartDateTime, endDate: end, actualTestDuration: actual || "", unit: "Hours" };
}

// The chamber of a test: the one picked in the job card, else that of the job card's slot booking
// (the booking at the time of the test, or the only chamber booked for the job card)
function chamberOf(t, bookings) {
  const own = String(t.testMachine || "").trim();
  if (own) return { name: own };
  const at = time(t.testStartDateTime);
  const during = bookings.filter((b) => time(b.slot_start_datetime) <= at && at < time(b.slot_end_datetime));
  const names = [...new Set((during.length ? during : bookings).map((b) => String(b.chamber_allotted || "").trim()).filter(Boolean))];
  return names.length === 1 ? { name: names[0], booked: true } : { name: "" };
}

async function ts2Usage({ from, to, now = Date.now() }) {
  const [tests, slots] = await Promise.all([
    query(
      `SELECT t.id, t.jcNumber, t.testName, t.testMachine, t.testStartDateTime, t.testEndDateTime, t.testDuration, t.actualTestDuration, j.slotBookingId
       FROM emi_tests_details_table t LEFT JOIN emi_jobcards j ON j.jcNumber = t.jcNumber`,
    ),
    query(
      `SELECT id, booking_id, jc_number, chamber_allotted, slot_start_datetime, slot_end_datetime FROM emi_slot_table
       WHERE slot_start_datetime IS NOT NULL AND slot_end_datetime IS NOT NULL`,
    ),
  ]);
  const byJc = new Map();
  const byId = new Map();
  for (const s of slots) {
    byId.set(s.booking_id, s);
    if (s.jc_number) byJc.set(s.jc_number, [...(byJc.get(s.jc_number) || []), s]);
  }
  const finder = machineFinder(TS2_MACHINES.map((name, i) => ({ id: i + 1, chamber_id: name })));
  const since = from ?? firstOf([...tests.map((t) => t.testStartDateTime), ...slots.map((s) => s.slot_start_datetime)], now);
  const until = Math.min(to ?? now, now);

  let fromBooking = 0;
  const without = new Map(); // job card -> tests in the period without a chamber
  const rows = [];
  for (const t of tests) {
    const row = runRow(t);
    const run = runOf(row);
    const inPeriod = !!run && run.start < until && run.end > since;
    const booking = byId.get(t.slotBookingId);
    const chamber = chamberOf(t, byJc.get(t.jcNumber) || (booking ? [booking] : []));
    if (!chamber.name) {
      if (inPeriod) without.set(t.jcNumber, (without.get(t.jcNumber) || 0) + 1);
      continue;
    }
    if (chamber.booked && inPeriod) fromBooking += 1;
    rows.push({ ...row, testChamber: chamber.name });
  }
  const usage = machineUsage({ finder, tests: rows, from: since, to, now });
  return { ...withBookings(usage, slots, { finder, to, now }), fromBooking, without };
}

function emiMachinesAPIs(app) {
  // startDate / endDate: YYYY-MM-DD, both days included; chamber: one machine's id
  app.get("/api/emi/machine-usage", async (req, res) => {
    try {
      const access = await accessOf(req.session?.user_id);
      if (!access) return res.status(401).json({ error: "Please log in again" });
      if (!access.menus.includes("ts2_utilization")) return res.status(403).json({ error: "You don't have access to the TS2 machine utilization" });
      const period = periodOf(req.query);
      if (period.error) return res.status(400).json({ error: period.error });
      const usage = await ts2Usage(period);
      const reply = usageReply(usage, req.query.chamber);
      Object.assign(reply.summary, {
        chamberFromBooking: usage.fromBooking,
        testsWithoutChamber: [...usage.without.values()].reduce((a, b) => a + b, 0),
        // the latest ten, and how many more
        moreWithoutChamber: Math.max(usage.without.size - 10, 0),
        jobcardsWithoutChamber: [...usage.without.keys()].slice(-10).reverse(),
      });
      res.json(reply);
    } catch (err) {
      console.error("TS2 machine usage error:", err);
      res.status(500).json({ error: "Failed to fetch the TS2 machine utilization" });
    }
  });
}

module.exports = { emiMachinesAPIs, ts2Usage };
