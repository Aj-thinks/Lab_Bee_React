// Which units (EUT rows of the job card) the test rows of a report cover, by serial number.
// Serial numbers are typed freely: "001, 002", "082 to 088 & 090 to 092", "SL-001 - SL-010".

const NOT_SERIAL = /^(refer|as\b|all\b|see\b|attached|nil\b|n\/?a\b|none\b|[-–.]+$)/i;
const MAX_RANGE = 2000;

const keyOf = (s) => {
  const t = String(s || "")
    .toLowerCase()
    .replace(/^(s\/?n|sl\.?\s*no\.?|serial\s*(no\.?|number)?)\s*[:.\-]?\s*/i, "")
    .replace(/\s+/g, "");
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, "") : t; // 1 is 001
};

// "082 to 088", "SL-001 - SL-010"; with a dash only when it can't be one serial number (24-0012)
const rangeOf = (text) => {
  const m = text.match(/^([^\d]*|.*?[^\d])(\d+)\s*(to|-|–)\s*(.*?)(\d+)$/i);
  if (!m) return null;
  const [, prefix, from, sign, prefix2, to] = m;
  if (prefix2.trim() && prefix2.trim() !== prefix.trim()) return null;
  // "001-010", "SL-001 - SL-010"; not "MODEL-12-24"
  if (sign.toLowerCase() !== "to" && (from.length !== to.length || prefix2.trim() !== prefix.trim())) return null;
  const n = Number(to) - Number(from) + 1;
  if (n < 2 || n > MAX_RANGE) return null;
  return Array.from({ length: n }, (_, i) => `${prefix}${String(Number(from) + i).padStart(from.length, "0")}`);
};

/** The serial numbers of a text, ranges written out: [{ text, key }]; [] for "As attached", blank... */
export const serialList = (text) => {
  const seen = new Set();
  return String(text || "")
    .split(/,|;|&|\band\b|\n/i)
    .map((t) => t.trim())
    .filter((t) => t && !NOT_SERIAL.test(t))
    .flatMap((t) => rangeOf(t) || [t])
    .map((t) => ({ text: t, key: keyOf(t) }))
    .filter((t) => t.key && !seen.has(t.key) && seen.add(t.key));
};

const kindOf = (u) => [u.nomenclature, u.partNo, u.modelNo].map((x) => String(x || "").trim().toLowerCase()).join("|");
const alike = (a, b) => Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a));

/**
 * The units of several test rows, in the order of the tests. A unit row of the job card shared
 * out between batches (001, 002, 003 with batches 001 / 002 / 003) becomes one row per batch, with
 * the batch's serial numbers and their count; a unit row that one of the tests covers completely
 * stays as it is. A unit already listed (the same samples in the next test) isn't repeated.
 * Serial numbers the job card doesn't have: listed under the job card's kind of unit when there is
 * only one kind, else without a name, and reported in `notFound`.
 * @param {object[]} units - EUT rows { nomenclature, qty, partNo, modelNo, serialNo }
 * @param {string[]} serialTexts - the EUT serial numbers of each test row
 * @returns {{ rows: object[], matched: boolean, notFound: string[] }} matched: any unit was found
 */
export const unitsOfTests = (units = [], serialTexts = []) => {
  const pool = units.map((u) => ({ u, list: serialList(u.serialNo) }));
  const tests = serialTexts.map((text) => ({ text: String(text || "").trim(), list: serialList(text) }));
  const oneKind = new Set(units.map(kindOf)).size === 1;
  const listed = new Set(); // "<unit row>:<serial>" and the serials not in the job card
  const rows = [];
  const notFound = [];
  let matched = false;

  const ownOf = (unit, test, same) => unit.list.filter((x) => test.list.some((w) => same(x.key, w.key)));
  const exact = (a, b) => a === b;
  for (const p of pool) p.whole = p.list.length > 0 && tests.some((t) => ownOf(p, t, exact).length === p.list.length);

  for (const t of tests) {
    if (!t.list.length) continue;
    const same = pool.some((p) => ownOf(p, t, exact).length) ? exact : alike;
    const found = new Set();
    pool.forEach((p, i) => {
      const own = ownOf(p, t, same);
      if (!own.length) return;
      matched = true;
      own.forEach((x) => t.list.forEach((w) => same(x.key, w.key) && found.add(w.key)));
      const fresh = (p.whole ? p.list : own).filter((x) => !listed.has(`${i}:${x.key}`));
      if (!fresh.length) return;
      fresh.forEach((x) => listed.add(`${i}:${x.key}`));
      if (fresh.length === p.list.length) rows.push({ ...p.u });
      else
        rows.push({
          ...p.u,
          // as typed in the test row ("082 to 088") when these are all its serial numbers
          serialNo: same === exact && fresh.length === t.list.length ? t.text : fresh.map((x) => x.text).join(", "),
          qty: String(fresh.length),
        });
    });
    const missing = t.list.filter((w) => !found.has(w.key));
    if (!missing.length) continue;
    notFound.push(missing.length === t.list.length ? t.text : missing.map((x) => x.text).join(", "));
    const fresh = missing.filter((w) => !listed.has(w.key));
    if (!fresh.length || !units.length) continue;
    fresh.forEach((w) => listed.add(w.key));
    rows.push({
      ...(oneKind ? units[0] : { nomenclature: "", partNo: "", modelNo: "" }),
      serialNo: fresh.length === t.list.length ? t.text : fresh.map((x) => x.text).join(", "),
      qty: String(fresh.length),
    });
  }
  return { rows, matched, notFound };
};

/** The units under test of one test row (its test data page); all of them when it names none */
export const unitsOfTest = (units = [], serialText = "") => {
  const { rows, notFound } = unitsOfTests(units, [serialText]);
  const oneKind = new Set(units.map(kindOf)).size === 1;
  return rows.length && (oneKind || !notFound.length) ? rows : units;
};
