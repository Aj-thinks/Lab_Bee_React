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

// Without case, punctuation and leading zeros
const keyOf = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/(^|\D)0+(?=\d)/g, "$1")
    .replace(/[^a-z0-9]+/g, "");
const isTestSetup = (name) => /^\s*test[\s_-]*setup\b/i.test(String(name || ""));

/**
 * specs: rows of ts1_chamber_spec. Gives { machines, of(text), ofCalibration(row) }:
 * machines are { key, name, listed, active }; of("VIB-1 & VIB-2") gives both shakers. A name
 * that is not in Chamber Specs gives a machine of its own with listed: false; a test setup
 * gives none.
 */
function machineFinder(specs) {
  const machines = specs.map((s) => ({ key: `spec-${s.id}`, name: s.chamber_id || s.chamber_name, listed: true, active: s.is_active !== 0 }));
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
    return found.length ? found : [{ key: `typed-${keyOf(text)}`, name: text.trim(), listed: false, active: true }];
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

const loadMachines = async () => machineFinder(await query("SELECT id, chamber_id, chamber_name, aliases, is_active FROM ts1_chamber_spec ORDER BY id"));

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

/**
 * When a test ran and its hours: the actual duration when it is given in hours, else start to
 * end. null when it can't be placed in time (no start) or has no hours yet.
 */
function runOf(t) {
  const start = t.startDate ? new Date(t.startDate).getTime() : NaN;
  const end = t.endDate ? new Date(t.endDate).getTime() : NaN;
  const span = end > start ? (end - start) / HOUR : 0;
  const actual = /^test$/i.test(String(t.unit || "").trim()) ? 0 : Number(t.actualTestDuration) || 0; // "3 Test" is not 3 hours
  const hours = actual > 0 ? actual : span;
  if (Number.isNaN(start) || !(hours > 0)) return null;
  const busy = span ? Math.min(hours, span) : hours;
  return { start, end: start + busy * HOUR, hours, scale: hours / busy };
}

const LEVELS = [[85, "OVER"], [70, "HIGH"], [50, "GOOD"], [30, "MOD"]];
const levelOf = (percent) => LEVELS.find(([min]) => percent >= min)?.[1] || "LOW";

/**
 * Run hours, utilisation and downtime of each machine between two moments (ms).
 * tests: rows of tests_details; breakdowns: { failed_at, repaired_at, machines }.
 * Only the hours inside the period count, also of a test or breakdown that began before it.
 * Utilisation is the share of the period (24 hours a day) the machine was running: tests that
 * share a chamber at the same time count once there, but each adds to the run hours.
 */
function machineUsage({ finder, tests, breakdowns = [], from = null, to, now = Date.now() }) {
  const until = Math.min(to ?? now, now);
  let untimed = 0;
  const runs = [];
  for (const t of tests) {
    const machines = finder.of(t.testChamber);
    if (!machines.length) continue;
    const run = runOf(t);
    if (run) runs.push({ ...run, machines, id: t.id });
    else if (Number(t.actualTestDuration) > 0) untimed += 1;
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
  for (const r of runs) {
    const a = Math.max(r.start, since);
    const b = Math.min(r.end, until);
    if (b <= a) continue;
    counted.add(r.id);
    for (const m of r.machines) {
      const row = rowOf(m);
      row.busy.push([a, b]);
      row.hours += ((b - a) / HOUR) * r.scale;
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
  const percent = (hours) => (periodHours ? round((hours / periodHours) * 100) : 0);
  const chambers = [...rows.values()]
    .map((r) => {
      const utilizationPercent = percent(coveredHours(r.busy));
      const down = coveredHours(r.down);
      return {
        id: r.machine.key,
        name: r.machine.name,
        listed: r.machine.listed,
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
  return { chambers, since, until, days, periodHours, tests: counted.size, untimed };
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
      avgUtilization: average("utilizationPercent"),
      downtimeHours: round(sum(chambers, "downtimeHours")),
      avgAvailability: usage.periodHours ? average("availabilityPercent") : null,
      testsWithoutStart: usage.untimed,
      dateRange: {
        start: dayjs(usage.since).format("YYYY-MM-DD"),
        // the last moment counted: midnight belongs to the day before
        end: dayjs(usage.until - 1).format("YYYY-MM-DD"),
        totalDays: usage.days,
        availableHours: round(usage.periodHours),
      },
    },
    chambers,
    options: usage.chambers.map((c) => ({ value: c.id, label: c.name })).sort((a, b) => a.label.localeCompare(b.label)),
  };
}

function machineUsageAPIs(app) {
  // Machine wise run hours, utilisation and downtime (TS1 > Chamber Run Hours).
  // startDate / endDate: YYYY-MM-DD, both days included; chamber: one machine's id
  app.get("/api/chamber-lifetime-totals", async (req, res) => {
    try {
      const access = await accessOf(req.session?.user_id);
      if (!access) return res.status(401).json({ error: "Please log in again" });
      if (!access.menus.includes("ts1_utilization")) return res.status(403).json({ error: "You don't have access to the TS1 chamber run hours" });
      const period = periodOf(req.query);
      if (period.error) return res.status(400).json({ error: period.error });
      const [finder, tests, breakdowns] = await Promise.all([
        loadMachines(),
        query("SELECT id, testChamber, startDate, endDate, actualTestDuration, unit FROM tests_details WHERE testChamber IS NOT NULL AND testChamber <> ''"),
        query(
          `SELECT b.failed_at, b.repaired_at, COALESCE(c.chamber_name, b.chamber_name) AS chamber_name, c.chamber_id
           FROM ts1_chamber_breakdowns b LEFT JOIN chamber_calibration c ON c.id = b.chamber_id`,
        ),
      ]);
      const usage = machineUsage({
        finder,
        tests,
        breakdowns: breakdowns.map((b) => ({ ...b, machines: finder.ofCalibration(b) })),
        from: period.from,
        to: period.to,
      });
      res.json(usageReply(usage, req.query.chamber));
    } catch (err) {
      console.error("Machine usage error:", err);
      res.status(500).json({ error: "Failed to fetch chamber run hours" });
    }
  });
}

module.exports = { machineUsageAPIs, machineUsage, usageReply, periodOf, machineFinder, loadMachines, coveredHours };
