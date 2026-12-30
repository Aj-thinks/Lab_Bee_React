// The TS1 machines (Chamber Specs) behind the chamber names typed in tests, breakdowns and
// calibration, and how long each one ran and was down.
//
// One machine is written many ways: TCC-1 / TCC-01, HUMID-02 / HUMD-02, "Rain Chamber", and
// "VIB-1 & VIB-2" is two machines. Everything that adds up per chamber goes through here, so
// that a machine is one line with all its hours.

const dayjs = require("dayjs");
const { db } = require("../db");
const { accessOf } = require("../access/accessControl");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const HOUR = 3600 * 1000;
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const roundPercent = (n) => round(n, n < 1 ? 2 : 1); // 0.06% is not 0.1%

// Without case, punctuation and leading zeros
const keyOf = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/(^|\D)0+(?=\d)/g, "$1")
    .replace(/[^a-z0-9]+/g, "");
// Measuring instruments and accessories, as named in Chamber Calibration ("ACCELEROMETER SENSOR",
// "100 LPM (RAIN CHAMBER)") and Chamber Specs ("IP1X TO 4X PROBES")
const INSTRUMENT =
  /\b(probes?|gau?ges?|scales?|tapes?|sensors?|callipers?|calipers?|\w*meters?|nozzles?|timers?|sieves?|controllers?|collectors?|stop\s?watch(es)?|lpm|data\s?loggers?|thermocouples?|weights?|weighing)\b/i;
const isTestSetup = (name) => /^\s*test[\s_-]*setup\b/i.test(String(name || ""));

/**
 * specs: rows of ts1_chamber_spec; calibration: rows of chamber_calibration (chamber_id,
 * chamber_name), to know the instruments. Gives { machines, of(text), ofCalibration(row) }:
 * machines are { key, name, listed, active, instrument }; of("VIB-1 & VIB-2") gives both shakers. A name
 * that is not in Chamber Specs gives a machine of its own with listed: false; a test setup
 * gives none.
 */
function machineFinder(specs, calibration = []) {
  const machines = specs.map((s) => ({
    key: `spec-${s.id}`,
    name: s.chamber_id || s.chamber_name,
    detail: s.chamber_name || "",
    names: [s.chamber_id, s.chamber_name, ...String(s.aliases || "").split(",")].map((x) => String(x || "").trim()).filter(Boolean),
    listed: true,
    active: s.is_active !== 0,
    instrument: INSTRUMENT.test(`${s.chamber_id || ""} ${s.chamber_name || ""}`),
  }));
  // in Chamber Calibration but not a chamber of Chamber Specs: an instrument
  const calibrated = new Set(calibration.flatMap((c) => [c.chamber_id, c.chamber_name]).map(keyOf).filter(Boolean));
  const byKey = new Map();
  specs.forEach((s, i) => {
    for (const name of [s.chamber_id, s.chamber_name, ...String(s.aliases || "").split(",")]) {
      const k = keyOf(name);
      if (k && !byKey.has(k)) byKey.set(k, machines[i]);
    }
  });
  const find = (name) => byKey.get(keyOf(name)) || null;
  const known = new Map(); // text -> machines
  const lookUp = (text) => {
    if (!keyOf(text) || isTestSetup(text)) return [];
    const whole = find(text); // names may hold "&" or "/" themselves
    if (whole) return [whole];
    const parts = text.split(/[,;&]+|\band\b/i).flatMap((p) => (find(p) ? [p] : p.split("/")));
    const found = [...new Set(parts.map(find).filter(Boolean))];
    return found.length ? found : [
      { key: `typed-${keyOf(text)}`, name: text.trim(), detail: "", listed: false, active: true, instrument: calibrated.has(keyOf(text)) || INSTRUMENT.test(text) },
    ];
  };
  const of = (value) => {
    const text = String(value || "");
    if (!known.has(text)) known.set(text, lookUp(text));
    return known.get(text);
  };
  // A Chamber Calibration row: "HUMD-04 (FUNGUS TEST ONLY)" is HUMD-04, "VIB-02 & TCC-05" is
  // both; an instrument (measuring tape, sensor...) is no machine: []
  const ofCalibration = (c) => {
    for (const name of [c.chamber_id, String(c.chamber_id || "").replace(/\(.*?\)/g, ""), c.chamber_name]) {
      const found = of(name).filter((m) => m.listed);
      if (found.length) return found;
    }
    return [];
  };
  return { machines, of, ofCalibration };
}

const loadMachines = async () =>
  machineFinder(
    await query("SELECT id, chamber_id, chamber_name, aliases, is_active FROM ts1_chamber_spec ORDER BY id"),
    await query("SELECT chamber_id, chamber_name FROM chamber_calibration"),
  );

/** Hours covered by [from, to] spans (ms); time in several of them counts once */
function coveredHours(spans) {
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total / HOUR;
}

/** The hours typed as an actual duration: "3", "2.5 hrs", "2:30", "90 min"; 0 when there are none */
function typedHours(value) {
  const text = String(value ?? "").trim();
  const clock = text.match(/^(\d+):([0-5]\d)$/);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  const m = text.match(/^(\d+(?:\.\d+)?|\.\d+)\s*(h|hrs?|hours?|m|mins?|minutes?)?\.?$/i);
  if (!m) return 0;
  return /^m/i.test(m[2] || "") ? Number(m[1]) / 60 : Number(m[1]);
}

/**
 * When a test ran and its hours. The actual duration of the job card counts: the test ran that
 * long from its start. Only without one (or when its unit is "Test": "3 Test" is not 3 hours) it
 * is start to end. null when it can't be placed in time (no start) or has no hours yet.
 * noActual: counted from start to end; tooLong: the actual duration is more than start to end.
 */
function runOf(t) {
  const start = t.startDate ? new Date(t.startDate).getTime() : NaN;
  const end = t.endDate ? new Date(t.endDate).getTime() : NaN;
  const span = end > start ? (end - start) / HOUR : 0;
  const actual = /^test$/i.test(String(t.unit || "").trim()) ? 0 : typedHours(t.actualTestDuration);
  const hours = actual || span;
  if (Number.isNaN(start) || !(hours > 0)) return null;
  return { start, end: start + hours * HOUR, hours, span, noActual: !actual, tooLong: actual > 0 && span > 0 && actual > span + 0.05 };
}

const LEVELS = [[85, "OVER"], [70, "HIGH"], [50, "GOOD"], [30, "MOD"]];
const levelOf = (percent) => LEVELS.find(([min]) => percent >= min)?.[1] || "LOW";

/**
 * Run hours, utilisation and downtime of each machine between two moments (ms).
 * tests: rows of tests_details, with jc (job card number); breakdowns: { failed_at, repaired_at, machines }.
 * shown(machine): false for a machine that is left out; it is in `hidden`, not in `chambers`.
 * Only the hours inside the period count, also of a test or breakdown that began before it.
 * Utilisation is the share of the period (24 hours a day) the machine was running: tests that
 * share a chamber at the same time count once there, but each adds to the run hours.
 */
function machineUsage({ finder, tests, breakdowns = [], from = null, to, now = Date.now(), shown = () => true }) {
  const until = Math.min(to ?? now, now);
  let untimed = 0;
  const runs = [];
  for (const t of tests) {
    const machines = finder.of(t.testChamber);
    if (!machines.length) continue;
    const run = runOf(t);
    if (run) runs.push({ ...run, machines, id: t.id, jc: t.jc, test: t.test });
    else if (machines.some(shown) && typedHours(t.actualTestDuration) > 0) untimed += 1;
  }
  const since = from ?? runs.reduce((min, r) => Math.min(min, r.start), until);
  const periodHours = Math.max((until - since) / HOUR, 0);
  const days = Math.max(Math.ceil(periodHours / 24), 0);

  const rows = new Map();
  const rowOf = (m) => {
    if (!rows.has(m.key)) rows.set(m.key, { machine: m, busy: [], down: [], hours: 0, full: 0, tests: 0, breakdowns: 0, first: null, last: null });
    return rows.get(m.key);
  };
  finder.machines.filter((m) => m.active).forEach(rowOf); // idle machines are shown too
  const counted = new Set();
  const noActual = [];
  const tooLong = [];
  const testHours = []; // the hours of each test in the period, for "run hours by test"
  for (const r of runs) {
    const a = Math.max(r.start, since);
    const b = Math.min(r.end, until);
    if (b <= a) continue;
    if (r.machines.some(shown)) {
      counted.add(r.id);
      const check = { id: r.id, jc: r.jc || "", test: r.test || "", chamber: r.machines.map((m) => m.name).join(" & "), hours: round(r.hours, 2), span: round(r.span, 2) };
      if (r.noActual) noActual.push(check);
      testHours.push({ test: String(r.test || "").trim(), hours: (b - a) / HOUR, machines: r.machines.filter(shown).map((m) => m.key) });
      if (r.tooLong) tooLong.push(check);
    }
    for (const m of r.machines) {
      const row = rowOf(m);
      row.busy.push([a, b]);
      row.hours += (b - a) / HOUR;
      row.full += r.hours;
      row.tests += 1;
      row.first = Math.min(row.first ?? r.start, r.start);
      row.last = Math.max(row.last ?? r.start, r.start);
    }
  }
  for (const d of breakdowns) {
    const a = Math.max(new Date(d.failed_at).getTime(), since);
    const b = Math.min(d.repaired_at ? new Date(d.repaired_at).getTime() : now, until);
    if (!(b > a)) continue;
    for (const m of d.machines) {
      const row = rowOf(m);
      row.down.push([a, b]);
      row.breakdowns += 1;
    }
  }
  const month = (ms) => (ms == null ? "" : dayjs(ms).format("MMMM YYYY"));
  const percent = (hours) => (periodHours ? roundPercent((hours / periodHours) * 100) : 0);
  const all = [...rows.values()]
    .map((r) => {
      const busy = coveredHours(r.busy);
      const utilizationPercent = percent(busy);
      const down = coveredHours(r.down);
      return {
        id: r.machine.key,
        name: r.machine.name,
        detail: r.machine.detail || "",
        listed: r.machine.listed,
        instrument: !!r.machine.instrument,
        shown: shown(r.machine),
        busyHours: round(busy), // tests at the same time once: what the utilisation is made from
        totalTests: r.tests,
        totalRunHours: round(r.hours),
        avgTestDuration: r.tests ? round(r.full / r.tests) : 0,
        firstTestDate: r.first && new Date(r.first),
        lastTestDate: r.last && new Date(r.last),
        firstTestMonth: month(r.first),
        lastTestMonth: month(r.last),
        utilizationPercent,
        utilizationLevel: levelOf(utilizationPercent),
        avgRunHoursPerMonth: round(days > 30 ? r.hours / (days / 30) : r.hours),
        breakdowns: r.breakdowns,
        downtimeHours: round(down),
        availabilityPercent: periodHours ? round(100 - (down / periodHours) * 100) : null,
      };
    })
    .sort((a, b) => b.totalRunHours - a.totalRunHours || a.name.localeCompare(b.name));
  const latest = (list) => list.sort((a, b) => b.id - a.id);
  return {
    chambers: all.filter((c) => c.shown),
    hidden: all.filter((c) => !c.shown),
    since,
    until,
    days,
    periodHours,
    tests: counted.size,
    untimed,
    // for the graphs: when each machine ran, by machine id
    busy: new Map([...rows].map(([key, r]) => [key, r.busy])),
    testHours,
    noActual: latest(noActual),
    tooLong: latest(tooLong),
  };
}

/** The slot bookings beside the tests: booked hours of each chamber, up to now (both labs) */
function withBookings(usage, slots, { finder, to, now = Date.now(), shown }) {
  const booked = machineUsage({
    finder,
    tests: slots.map((s) => ({ id: s.id, testChamber: s.chamber_allotted, startDate: s.slot_start_datetime, endDate: s.slot_end_datetime })),
    from: usage.since,
    to,
    now,
    shown,
  });
  const add = (key) => {
    const bookedOf = new Map(booked[key].map((c) => [c.id, c]));
    const seen = new Set(usage[key].map((c) => c.id));
    // a chamber that was only booked, under a name of its own
    const onlyBooked = booked[key]
      .filter((c) => !seen.has(c.id))
      .map((c) => ({ ...c, totalTests: 0, totalRunHours: 0, busyHours: 0, avgTestDuration: 0, firstTestMonth: "", lastTestMonth: "", firstTestDate: null, lastTestDate: null, utilizationPercent: 0, utilizationLevel: "LOW", avgRunHoursPerMonth: 0 }));
    return [...usage[key], ...onlyBooked].map((c) => {
      const b = bookedOf.get(c.id);
      const ran = usage.busy.get(c.id) || [];
      return {
        ...c,
        bookings: b?.totalTests || 0,
        bookedHours: b?.totalRunHours || 0,
        bookedPercent: b?.utilizationPercent || 0,
        // booked, but no test was running then
        bookedUnusedHours: round(coveredHours([...ran, ...(booked.busy.get(c.id) || [])]) - coveredHours(ran)),
      };
    });
  };
  return { ...usage, chambers: add("chambers"), hidden: add("hidden"), booked: booked.busy };
}

/** The graphs of the run hours pages: hours and utilisation over time, and hours by test */
function chartsOf(usage, chambers, averaged) {
  const { since, until } = usage;
  const unit = usage.days <= 31 ? "day" : usage.days <= 183 ? "week" : "month";
  const inside = (spans, a, b) => spans.map(([x, y]) => [Math.max(x, a), Math.min(y, b)]).filter(([x, y]) => y > x);
  const length = (spans) => spans.reduce((s, [x, y]) => s + (y - x), 0) / HOUR;
  const overTime = [];
  if (until > since) {
    for (let d = dayjs(since).startOf(unit); d.valueOf() < until; d = d.add(1, unit)) {
      const a = Math.max(d.valueOf(), since);
      const b = Math.min(d.add(1, unit).valueOf(), until);
      const total = (from) => chambers.reduce((s, c) => s + length(inside(from?.get(c.id) || [], a, b)), 0);
      const running = averaged.reduce((s, c) => s + coveredHours(inside(usage.busy.get(c.id) || [], a, b)), 0);
      const label = { day: "DD MMM", week: "DD MMM", month: "MMM YY" }[unit];
      overTime.push({
        label: dayjs(unit === "month" ? d : a).format(label),
        run: round(total(usage.busy)),
        booked: round(total(usage.booked)),
        utilization: averaged.length ? roundPercent((running / (((b - a) / HOUR) * averaged.length)) * 100) : 0,
      });
    }
  }
  const ids = new Set(chambers.map((c) => c.id));
  const tests = new Map();
  for (const t of usage.testHours) {
    if (!t.machines.some((m) => ids.has(m))) continue;
    const key = t.test.toLowerCase() || "-";
    const row = tests.get(key) || { name: t.test || "No test name", hours: 0, tests: 0 };
    row.hours += t.hours;
    row.tests += 1;
    tests.set(key, row);
  }
  const byTest = [...tests.values()].sort((a, b) => b.hours - a.hours).slice(0, 50).map((t) => ({ ...t, hours: round(t.hours) }));
  return { unit, overTime, byTest };
}

/** Where "all time" starts: the first test or booking, so that run and booked hours are of the same period */
function firstOf(dates, now = Date.now()) {
  const past = dates.map((d) => (d ? new Date(d).getTime() : NaN)).filter((t) => t < now);
  return past.length ? past.reduce((a, b) => Math.min(a, b)) : now;
}

const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) && dayjs(d).isValid();

/** The period asked for (YYYY-MM-DD, both days included): { from, to } in ms, null when open; or { error } */
function periodOf({ startDate, endDate }) {
  if ((startDate && !isDay(startDate)) || (endDate && !isDay(endDate))) return { error: "Dates must be YYYY-MM-DD" };
  if (startDate && endDate && startDate > endDate) return { error: "startDate cannot be after endDate." };
  return {
    from: startDate ? dayjs(startDate).startOf("day").valueOf() : null,
    to: endDate ? dayjs(endDate).endOf("day").valueOf() + 1 : null,
  };
}

/** What the run hours pages (TS1 and TS2) get: the machines, or the one asked for, and their totals */
function usageReply(usage, chamber) {
  const one = chamber && chamber !== "all";
  const chambers = one ? usage.chambers.filter((c) => c.id === chamber) : usage.chambers;
  const sum = (list, key) => list.reduce((s, c) => s + c[key], 0);
  // the averages are of the lab's machines, not of names that are not in Chamber Specs
  const listed = chambers.filter((c) => c.listed);
  const averaged = listed.length ? listed : chambers;
  const average = (key) => (averaged.length ? round(sum(averaged, key) / averaged.length) : 0);
  return {
    summary: {
      totalChambers: chambers.length,
      totalRunHours: round(sum(chambers, "totalRunHours")),
      totalTests: one ? sum(chambers, "totalTests") : usage.tests, // a test on both shakers is one test
      avgRunHoursPerChamber: average("totalRunHours"),
      // from the hours, not from the rounded percentages
      avgUtilization: averaged.length && usage.periodHours ? roundPercent((sum(averaged, "busyHours") / (usage.periodHours * averaged.length)) * 100) : 0,
      bookedHours: round(sum(chambers, "bookedHours")),
      bookings: sum(chambers, "bookings"),
      downtimeHours: round(sum(chambers, "downtimeHours")),
      avgAvailability: usage.periodHours ? average("availabilityPercent") : null,
      testsWithoutStart: usage.untimed,
      // for people to check in the job cards: how many, and the latest twenty
      noActual: usage.noActual.length,
      noActualTests: usage.noActual.slice(0, 20),
      tooLong: usage.tooLong.length,
      tooLongTests: usage.tooLong.slice(0, 20),
      dateRange: {
        start: dayjs(usage.since).format("YYYY-MM-DD"),
        // the last moment counted: midnight belongs to the day before
        end: dayjs(usage.until - 1).format("YYYY-MM-DD"),
        totalDays: usage.days,
        availableHours: round(usage.periodHours),
      },
    },
    chambers,
    charts: chartsOf(usage, chambers, averaged),
    options: usage.chambers.map((c) => ({ value: c.id, label: c.name })).sort((a, b) => a.label.localeCompare(b.label)),
  };
}

// ---- Which machines the TS1 page shows ------------------------------------------------------
// Chambers are shown and instruments are not, until someone saves other ticks (shared by
// everyone). A machine that is new after that follows the same rule.

let shownReady = null;
const ensureShownTable = () => {
  shownReady ??= query(`
    CREATE TABLE IF NOT EXISTS ts1_run_hours_shown (
      machine_key VARCHAR(191) NOT NULL PRIMARY KEY,
      is_shown TINYINT(1) NOT NULL,
      changed_by VARCHAR(255),
      changed_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) COMMENT='Machines ticked or unticked on TS1 Chamber Run Hours'`).catch((err) => {
    shownReady = null;
    throw err;
  });
  return shownReady;
};
async function shownMachines() {
  await ensureShownTable();
  const chosen = new Map((await query("SELECT machine_key, is_shown FROM ts1_run_hours_shown")).map((r) => [r.machine_key, !!r.is_shown]));
  return (m) => chosen.get(m.key.slice(0, 191)) ?? !m.instrument;
}

async function ts1Usage(period) {
  const [finder, shown, tests, breakdowns, slots] = await Promise.all([
    loadMachines(),
    shownMachines(),
    query(
      `SELECT id, jc_number AS jc, testName AS test, testChamber, startDate, endDate, actualTestDuration, unit
       FROM tests_details WHERE testChamber IS NOT NULL AND testChamber <> ''`,
    ),
    query(
      `SELECT b.failed_at, b.repaired_at, COALESCE(c.chamber_name, b.chamber_name) AS chamber_name, c.chamber_id
       FROM ts1_chamber_breakdowns b LEFT JOIN chamber_calibration c ON c.id = b.chamber_id`,
    ),
    query(
      `SELECT id, chamber_allotted, slot_start_datetime, slot_end_datetime FROM bookings_table
       WHERE slot_start_datetime IS NOT NULL AND slot_end_datetime IS NOT NULL`,
    ),
  ]);
  const from = period.from ?? firstOf([...tests.map((t) => t.startDate), ...slots.map((s) => s.slot_start_datetime)]);
  const usage = machineUsage({ finder, tests, breakdowns: breakdowns.map((b) => ({ ...b, machines: finder.ofCalibration(b) })), from, to: period.to, shown });
  return withBookings(usage, slots, { finder, to: period.to, shown });
}

async function mayUse(req) {
  const access = await accessOf(req.session?.user_id);
  if (!access) throw Object.assign(new Error("Please log in again"), { status: 401 });
  if (!access.menus.includes("ts1_utilization")) throw Object.assign(new Error("You don't have access to the TS1 chamber run hours"), { status: 403 });
  return access;
}

function machineUsageAPIs(app) {
  ensureShownTable().catch((err) => console.error("ts1_run_hours_shown table error:", err));

  // Machine wise run hours, utilisation and downtime (TS1 > Chamber Run Hours).
  // startDate / endDate: YYYY-MM-DD, both days included; chamber: one machine's id
  app.get("/api/chamber-lifetime-totals", async (req, res) => {
    try {
      await mayUse(req);
      const period = periodOf(req.query);
      if (period.error) return res.status(400).json({ error: period.error });
      const usage = await ts1Usage(period);
      const pick = (c) => ({ key: c.id, label: c.name, detail: c.instrument ? "Instrument" : c.listed ? c.detail : "Not in Chamber Specs", shown: c.shown, instrument: c.instrument, tests: c.totalTests });
      res.json({
        ...usageReply(usage, req.query.chamber),
        // every machine, for "Chambers shown"
        machines: [...usage.chambers, ...usage.hidden].map(pick).sort((a, b) => a.instrument - b.instrument || a.label.localeCompare(b.label)),
      });
    } catch (err) {
      if (!err.status) console.error("Machine usage error:", err);
      res.status(err.status || 500).json({ error: err.status ? err.message : "Failed to fetch chamber run hours" });
    }
  });

  // hidden: the keys of the machines not to show, of all those on the page (`keys`)
  app.put("/api/chamber-run-hours/shown", async (req, res) => {
    try {
      const access = await mayUse(req);
      const list = (v) => [...new Set((Array.isArray(v) ? v : []).map((k) => String(k).slice(0, 191)).filter((k) => /^(spec|typed)-/.test(k)))].slice(0, 2000);
      const keys = list(req.body?.keys);
      const hidden = new Set(list(req.body?.hidden));
      if (!keys.some((k) => !hidden.has(k))) return res.status(400).json({ error: "Keep at least one chamber shown" });
      await ensureShownTable();
      await query("INSERT INTO ts1_run_hours_shown (machine_key, is_shown, changed_by) VALUES ? ON DUPLICATE KEY UPDATE is_shown = VALUES(is_shown), changed_by = VALUES(changed_by)", [
        keys.map((k) => [k, hidden.has(k) ? 0 : 1, access.user.name]),
      ]);
      res.json({ hidden: [...hidden] });
    } catch (err) {
      if (!err.status) console.error("Run hours chambers error:", err);
      res.status(err.status || 500).json({ error: err.status ? err.message : "Could not save the chamber list" });
    }
  });
}

module.exports = { machineUsageAPIs, ts1Usage, machineUsage, withBookings, runOf, typedHours, usageReply, periodOf, firstOf, machineFinder, loadMachines, coveredHours };
