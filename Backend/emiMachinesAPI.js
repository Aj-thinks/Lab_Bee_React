// Run hours and utilisation of the TS2 chambers (TS2 > Machine Utilization): the tests of the
// TS2 job cards, and beside them the hours booked in the slot booking.

const { db } = require("./db");
const { accessOf } = require("./access/accessControl");
const { machineFinder, machineUsage, periodOf, usageReply } = require("./ts1/machines");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

// As in the TS2 slot booking and the job card (frontend EMI/EMISlotBooking.jsx, EMI/StepTwo.js)
const TS2_MACHINES = ["Main Chamber", "CS Lab 1", "CS Lab 2"];
const HOUR = 3600 * 1000;
const time = (v) => (v ? new Date(v).getTime() : NaN);

// The hours of a test: the actual duration in hours when it fits between start and end (some were
// typed in minutes), else start to end; without an end, the planned minutes
function hoursOf(t) {
  const span = (time(t.testEndDateTime) - time(t.testStartDateTime)) / HOUR;
  const actual = Number(t.actualTestDuration) || 0;
  if (span > 0) return actual > 0 && actual <= span ? actual : span;
  return (Number(t.testDuration) || 0) / 60 || actual;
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
      `SELECT t.id, t.jcNumber, t.testMachine, t.testStartDateTime, t.testEndDateTime, t.testDuration, t.actualTestDuration, j.slotBookingId
       FROM emi_tests_details_table t LEFT JOIN emi_jobcards j ON j.jcNumber = t.jcNumber
       WHERE t.testStartDateTime IS NOT NULL`,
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
  // one start for both, so that run and booked hours are shares of the same period
  const starts = [...tests.map((t) => time(t.testStartDateTime)), ...slots.map((s) => time(s.slot_start_datetime))].filter((x) => x < now);
  const since = from ?? (starts.length ? Math.min(...starts) : now);
  const until = Math.min(to ?? now, now);

  let fromBooking = 0;
  const without = new Map(); // job card -> tests in the period without a chamber
  const rows = [];
  for (const t of tests) {
    const start = time(t.testStartDateTime);
    const hours = hoursOf(t);
    const inPeriod = hours > 0 && start < until && start + hours * HOUR > since;
    const booking = byId.get(t.slotBookingId);
    const chamber = chamberOf(t, byJc.get(t.jcNumber) || (booking ? [booking] : []));
    if (!chamber.name) {
      if (inPeriod) without.set(t.jcNumber, (without.get(t.jcNumber) || 0) + 1);
      continue;
    }
    if (chamber.booked && inPeriod) fromBooking += 1;
    rows.push({ id: t.id, testChamber: chamber.name, startDate: t.testStartDateTime, endDate: t.testEndDateTime, actualTestDuration: hours, unit: "Hours" });
  }
  const usage = machineUsage({ finder, tests: rows, from: since, to, now });
  const booked = machineUsage({
    finder,
    tests: slots.map((s) => ({ id: s.id, testChamber: s.chamber_allotted, startDate: s.slot_start_datetime, endDate: s.slot_end_datetime })),
    from: since,
    to,
    now,
  });
  const bookedOf = new Map(booked.chambers.map((c) => [c.id, c]));
  const withBooked = (c) => {
    const b = bookedOf.get(c.id);
    return { ...c, bookings: b?.totalTests || 0, bookedHours: b?.totalRunHours || 0, bookedPercent: b?.utilizationPercent || 0 };
  };
  const seen = new Set(usage.chambers.map((c) => c.id));
  // a chamber that was only booked under a name of its own
  const onlyBooked = booked.chambers
    .filter((c) => !seen.has(c.id))
    .map((c) => ({ ...c, totalTests: 0, totalRunHours: 0, avgTestDuration: 0, firstTestMonth: "", lastTestMonth: "", firstTestDate: null, lastTestDate: null, utilizationPercent: 0, utilizationLevel: "LOW", avgRunHoursPerMonth: 0 }));
  return { ...usage, chambers: [...usage.chambers, ...onlyBooked].map(withBooked), fromBooking, without };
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
      const total = (key) => Math.round(reply.chambers.reduce((s, c) => s + c[key], 0) * 10) / 10;
      Object.assign(reply.summary, {
        bookedHours: total("bookedHours"),
        bookings: total("bookings"),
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
