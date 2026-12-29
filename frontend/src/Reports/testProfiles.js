// The test profile of a performed test: from the job card's test lines (Test Name, Standard, Test
// Profile), matched by the test's name. The two are typed differently ("THERMAL /TEMPERATURE
// CYCLING TEST" and "Thermal Cycling", "BURN IN TEST" and "Burn-In"), and several tests often share
// one standard (JSS-55555), so the standard alone doesn't tell which line a test belongs to.

const SHORT = {
  temp: "temperature",
  vib: "vibration",
  cyclic: "cycling",
  cycle: "cycling",
  tc: "thermal cycling",
  rv: "random vibration",
  ht: "high temperature",
  lt: "low temperature",
  dh: "damp heat",
};
const NOISE = new Set(["test", "tests", "testing", "the", "and", "of", "for", "on", "as", "per"]);

const normText = (v) => String(v || "").toLowerCase().replace(/\s+/g, " ").trim();

/** The words that tell a test: "THERMAL /TEMPERATURE CYCLING TEST" -> thermal, cycling */
export const testWords = (name) => {
  const words = String(name || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.replace(/^(rv|tc)\d$/, "$1"))
    .flatMap((w) => (SHORT[w] || w).split(" "))
    .filter((w) => !NOISE.has(w));
  // temperature cycling / shock is thermal cycling / shock
  const thermal = words.some((w) => w === "cycling" || w === "shock");
  return [...new Set(words.map((w) => (thermal && w === "temperature" ? "thermal" : w)))];
};

// 0 (another test) to 1 (the same words); one name inside the other counts, a shared word doesn't
const likeness = (a, b) => {
  if (!a.length || !b.length) return 0;
  const shared = a.filter((w) => b.includes(w)).length;
  const score = shared / new Set([...a, ...b]).size;
  return shared === Math.min(a.length, b.length) || score > 0.5 ? score : 0;
};

// The lines whose name fits a test best (more than one when they fit equally well)
const linesNamed = (lines, testName) => {
  const words = testWords(testName);
  const scored = lines.map((l) => ({ l, score: likeness(testWords(l.test), words) }));
  const best = Math.max(0, ...scored.map((x) => x.score));
  return best ? scored.filter((x) => x.score === best).map((x) => x.l) : [];
};

/**
 * @param {object} test - a performed test { testName, standard, testProfile }
 * @param {object[]} testLines - the job card's test lines { test, testStandard, testProfile }
 * @param {object[]} allTests - every performed test of the job card
 * @returns {string} "" when no line fits, or several do with different profiles: a wrong profile in
 *   a report is worse than an empty one
 */
export const profileFor = (test = {}, testLines = [], allTests = []) => {
  if (String(test.testProfile || "").trim()) return test.testProfile;
  const standard = normText(test.standard);
  const sameStandard = (l) => !!standard && normText(l.testStandard) === standard;
  const only = (list) => {
    const profiles = [...new Set(list.map((l) => String(l.testProfile || "").trim()))];
    return profiles.length === 1 ? profiles[0] : "";
  };

  const named = linesNamed(testLines, test.testName);
  if (named.length) return only(named) || only(named.filter(sameStandard));

  // no line with this name: the only line of the job card, or the only one with its standard,
  // unless that line is another test's
  const free = (l) => !allTests.some((t) => linesNamed(testLines, t.testName).includes(l));
  if (testLines.length === 1) return free(testLines[0]) ? only(testLines) : "";
  const byStandard = testLines.filter(sameStandard);
  return byStandard.length === 1 && free(byStandard[0]) ? only(byStandard) : "";
};

export const PROFILE_MATCH = 2; // content.profileMatch: filled in with the matching above

/**
 * Work saved before the matching by name (December 2026) can have another test's profile: put
 * right once. Only a profile that is exactly another line's is replaced, never one that was typed.
 * @returns {{ content: object, changed: number }}
 */
export const correctProfiles = (content, reportTests = [], testLines = []) => {
  if (!content || content.profileMatch >= PROFILE_MATCH) return { content, changed: 0 };
  const text = (v) => String(v || "").trim();
  const known = new Set(testLines.map((l) => text(l.testProfile)).filter(Boolean));
  const wrong = (value, right) => !!right && text(value) !== right && known.has(text(value));
  let changed = 0;
  const dataTables = { ...(content.dataTables || {}) };
  const rows = (content.rows || []).map((r) => {
    const right = text(reportTests.find((t) => t.id && String(t.id) === String(r.testId))?.testProfile);
    const table = dataTables[r.testId];
    if (table && wrong(table.severity, right)) dataTables[r.testId] = { ...table, severity: right };
    if (!wrong(r.profile, right)) return r;
    changed += 1;
    return { ...r, profile: right };
  });
  return {
    content: { ...content, rows, ...(content.dataTables ? { dataTables } : {}), profileMatch: PROFILE_MATCH },
    changed,
  };
};
