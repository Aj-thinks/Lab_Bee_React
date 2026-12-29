// How a TS1 report is laid out for each family of tests, following the lab's own reports
// (frontend/src/templates/Sample TS1 Testing Reports):
//   first page -> general info -> "It is certified..." chambers (+ test specifications)
//   -> Table 02 EUT/DUT -> Table 03 tests conducted (columns per family) -> notes -> Table 04
//   -> Appendix A photos (sample wise, or all before / setup / during / after)
//   -> test data page + graph (thermal) or controller printouts (vibration, on landscape pages;
//   ESS: pre-vibration photos + printouts, thermal cycling photos + test data + graph,
//   post-vibration photos + printouts; different tests in one report: the same, one stage per test
//   row, in the order of Table 03) -> disclaimer -> end.

import { serialList } from "./eutSerials";
import { PROFILE_MATCH } from "./testProfiles";

/** "Thermal Cycling Test" -> "THERMAL CYCLING" (the report adds "TEST REPORT" / "TEST PHOTOS") */
export const testTitle = (name) =>
  String(name || "")
    .trim()
    .replace(/\s+tests?$/i, "")
    .toUpperCase();

export const COLUMN_TEXT = {
  eutSerial: "EUT Serial No.",
  test: "Test",
  chamber: "Chamber/Make/Equipment SL no.",
  profile: "Test Profile",
  medium: "Medium Used",
  duration: "Total Duration",
  observation: "After Test Observation",
};

const NOTE_REPRESENTATIVE =
  "Note: All samples tested as per customer test profile and samples handed over to the representative of customer. Reports and Photos are in Appendix A.";
const NOTE_IP = "Note: All samples tested as per customer test profile and after test samples handed over to the customer.\nDetails and Photos are in Appendix A.";
const NOTE_FUNCTIONAL =
  "Note: All samples tested as per customer test profile and samples handed over to the customer for functional check.\nReports and Photos are in Appendix A.";
const GRAPH_TEMP = "NOTE: In the above graph X-axis indicates Date & Time (Hour) and Y-axis indicates Temperature (°C).";

export const FAMILIES = {
  ip: {
    label: "IP / Dust / Water / Rain",
    columns: ["eutSerial", "test", "chamber", "medium", "duration", "observation"],
    notes: NOTE_IP,
    observation: "No Ingress Observed",
    graph: false,
    graphNote: "",
    specs: true,
    photoMode: "sample",
  },
  thermal: {
    label: "Thermal / Climatic (graph)",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_REPRESENTATIVE,
    observation: "No Physical Damage Observed",
    graph: true,
    dataPage: true,
    graphNote: GRAPH_TEMP,
    specs: false,
    photoMode: "phase",
  },
  vibration: {
    label: "Vibration / Shock / Bump",
    landscapeGraphs: true,
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_FUNCTIONAL,
    observation: "No Physical Damage Observed",
    graph: true,
    graphNote: "",
    specs: false,
    photoMode: "sample",
  },
  ess: {
    label: "ESS (Vibration + Thermal Cycling)",
    title: "ENVIRONMENTAL STRESS SCREENING",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_REPRESENTATIVE,
    observation: "No Physical Damage Observed",
    graph: true,
    dataPage: true,
    graphNote: GRAPH_TEMP,
    specs: false,
    photoMode: "sample",
    photoGroups: "test", // per sub-test: its photos, then its printouts (usually landscape)
    landscapeGraphs: true,
    table3: { title: "Table 04: Random Vibration", headers: "Batch | Qty | Serial Number", rows: "" },
  },
  // e.g. thermal cycling, vibration, then pre-vibration + thermal cycling + post-vibration: every
  // test row is a stage of its own, printed in the order of Table 03
  sequence: {
    label: "Different tests in one report (a stage per row)",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_REPRESENTATIVE,
    observation: "No Physical Damage Observed",
    graph: true,
    dataPage: true,
    graphNote: GRAPH_TEMP,
    specs: true, // only for the rows that have some (dust, water, salt spray)
    photoMode: "sample",
    photoGroups: "test",
    landscapeGraphs: true,
  },
  saltfog: {
    label: "Salt Fog",
    columns: ["eutSerial", "test", "chamber", "duration", "observation"],
    notes: "Note: All samples tested as per customer test profile and samples handed over to the customer for functional test. Images and details included in Appendix-A.",
    observation: "Refer Table-04",
    graph: false,
    graphNote: "",
    specs: true,
    photoMode: "sample",
    table3: { title: "Table 04: After Test Observation details", headers: "Nomenclature | After Test Observation", rows: "" },
  },
  mechanical: {
    label: "Drop / Toppling",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_FUNCTIONAL,
    observation: "No Physical Damage Observed.",
    graph: false,
    graphNote: "",
    specs: false,
    photoMode: "sample",
  },
  general: {
    label: "Other tests",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_REPRESENTATIVE,
    observation: "No Physical Damage Observed",
    graph: true,
    graphNote: "",
    specs: false,
    photoMode: "phase",
  },
};

/** How the photos are arranged: "sample" (each sample: before, setup, during, after) or "phase" */
export const photoModeOf = (content) =>
  content?.photoMode || (reportBatches(content).length ? "sample" : FAMILIES[content?.family]?.photoMode || "phase");

/**
 * Batches: a report of several rows of the same test (one report for test batches), the thermal
 * cycling rows of an ESS report, or every row of a report of different tests ("sequence"; its
 * title is then the test's name). Each batch (a Table 03 row with its job card test row)
 * is a photo group and a graph group of its own, "@test:<test row id>": in the report its photos
 * ("TEST SETUP PHOTOS / BATCH-01"), its test data page and its graphs print together.
 */
const BATCH_GROUP = "@test:";
export const batchGroup = (testId) => `${BATCH_GROUP}${testId}`;
/** The test row id of a batch group, else null */
export const batchOfGroup = (group) => {
  const g = String(group || "").trim();
  return g.startsWith(BATCH_GROUP) ? g.slice(BATCH_GROUP.length) : null;
};
// "vibration", "thermal"...: the kind of test of a Table 03 row
const kindOfRow = (r) => r.kind || kindOfTest({ testName: r.test });
/** The batches of a report, in Table 03 order: [{ testId, group, title, label, kind }]; fewer than two -> [] */
export const reportBatches = (content) => {
  const ess = content?.family === "ess";
  const sequence = content?.family === "sequence";
  const seen = new Set();
  const rows = (content?.rows || []).filter(
    (r) => r.testId && (!ess || kindOfRow(r) === "thermal") && !seen.has(String(r.testId)) && seen.add(String(r.testId))
  );
  if (rows.length < (sequence ? 1 : 2)) return [];
  // a sequence: the test's name, numbered when the test comes more than once
  const names = rows.map((r) => testTitle(r.test) || "TEST");
  const nameOf = (i) => {
    const same = names.filter((n) => n === names[i]).length;
    return same > 1 ? `${names[i]}-${String(names.slice(0, i + 1).filter((n) => n === names[i]).length).padStart(2, "0")}` : names[i];
  };
  return rows.map((r, i) => {
    const testId = String(r.testId);
    const no = String(i + 1).padStart(2, "0");
    const title = String(content?.batchTitles?.[testId] || "").trim() || (sequence ? nameOf(i) : `BATCH-${no}`);
    const serial = String(r.eutSerial || "").trim();
    const label = sequence ? title : `${title}: ${(r.test || "").trim() || "Test"}`;
    return { testId, group: batchGroup(testId), title, label: `${label}${serial ? ` (${serial})` : ""}`, kind: kindOfRow(r) };
  });
};
/** How a photo / graph group is shown and printed: a batch by its title, else as it is */
export const groupTitle = (content, group) => {
  const id = batchOfGroup(group);
  if (id == null) return group;
  const title = reportBatches(content).find((b) => b.testId === id)?.title;
  // the only test left in a report that had more: its name
  return title || testTitle((content?.rows || []).find((r) => String(r.testId) === id)?.test) || "BATCH";
};
/**
 * The photos and graphs that belong to the report: not those of a test that was taken out of it
 * (content.leftOut). They are kept, and come back when the test is added again.
 */
export const photosInReport = (content, photos = []) => {
  const out = (content?.leftOut || []).map(String);
  return out.length ? photos.filter((p) => !out.includes(batchOfGroup(p.group))) : photos;
};

/**
 * The test data page (TEST DESCRIPTION + UNITS UNDER TEST) before the graphs:
 * "each" - before each batch's graphs (once in a report of one test, or ESS), "once" - only before
 * the first graph, "none" - not printed
 */
export const DATA_PAGE_MODES = [
  ["each", "Before each batch's graphs"],
  ["once", "Once, before the first graph"],
  ["none", "Not printed"],
];
export const dataPageModeOf = (content) => (DATA_PAGE_MODES.some(([k]) => k === content?.graphDataPage) ? content.graphDataPage : "each");

/**
 * Where new pages start (Photos step > Pages). All on by default, as in the lab's reports; off,
 * what follows goes on straight after, on the same page when it fits.
 */
export const PAGE_BREAKS = [
  ["afterTables", "New page after Table 03", "Photos (Appendix A), or the graphs, start on a new page"],
  ["stages", "New page for each batch / test stage", "Each batch's or ESS stage's photos start on a new page"],
  ["graphs", "New page before the graphs", "A run of graph images starts on a new page (a landscape graph or a Word file always does)"],
];
export const pageBreaksOf = (content) => ({ afterTables: true, stages: true, graphs: true, ...(content?.pageBreaks || {}) });

/** Where a report's photos can go, in print order */
/** A report photo: not a graph / test document ("graph") nor an attachment ("annex") */
export const isReportPhoto = (p) => !["graph", "annex"].includes(p?.phase);

export const PHOTO_PLACES = [
  ["before", "Before test"],
  ["setup", "Test setup"],
  ["axis_x", "X-axis"],
  ["axis_y", "Y-axis"],
  ["axis_z", "Z-axis"],
  ["during", "During test"],
  ["after", "After test"],
];
const AXES = ["axis_x", "axis_y", "axis_z"];

// "group" is a sample or an ESS stage; null when all the photos are together
// (an ESS batch is a thermal cycling batch)
export const isThermalStage = (content, group) => {
  const id = batchOfGroup(group);
  if (id == null) return familyOf("", group || "") === "thermal";
  return content?.family !== "sequence" || reportBatches(content).find((b) => b.testId === id)?.kind === "thermal";
};
/** Each stage has its photos, then its graphs (ESS, or different tests in one report) */
export const isStaged = (content) => FAMILIES[content?.family]?.photoGroups === "test";
// a stage of vibration (or shock): photos per axis
const isVibrationStage = (content, group) => {
  const id = batchOfGroup(group);
  if (content?.family !== "sequence" || id == null) return !isThermalStage(content, group);
  return ["vibration", "ess"].includes(reportBatches(content).find((b) => b.testId === id)?.kind);
};
const hasAxes = (content, group) => content?.family === "vibration" || (isStaged(content) && isVibrationStage(content, group));

/** The places that can be chosen: vibration has the axes too */
export const placesOffered = (content, group) => PHOTO_PLACES.filter(([k]) => hasAxes(content, group) || !AXES.includes(k));

/** The places in use: chosen in the builder, else the usual ones (a place with photos always stays) */
export const placesShown = (content, group, photos = []) => {
  const saved = content?.photoPlaces?.[group ?? "*"];
  const usual = batchOfGroup(group) != null && FAMILIES[content?.family]?.dataPage && isThermalStage(content, group)
    ? ["setup"] // a thermal batch: its TEST SETUP PHOTOS
    : isStaged(content) && group && isThermalStage(content, group)
      ? ["setup"]
      : isStaged(content) && group && isVibrationStage(content, group)
        ? AXES
        : placesOffered(content, group).map(([k]) => k);
  const chosen = saved || usual;
  return PHOTO_PLACES.filter(([k]) => chosen.includes(k) || photos.some((p) => p.phase === k && (group === null || (p.group || "").trim() === group)));
};

// ESS: vibration, thermal cycling, vibration again; each stage has its photos, then its graphs
const essStages = (content) => {
  const names = (content?.rows || []).map((r) => (r.test || "").trim());
  const vibration = testTitle(names.find((n) => familyOf("", n) === "vibration")).replace(/^(PRE|POST)[-\s]*/, "") || "RANDOM VIBRATION";
  const thermal = testTitle(names.find((n) => familyOf("", n) === "thermal")) || "THERMAL CYCLING";
  const batches = reportBatches(content);
  return [`PRE-${vibration} TEST SETUP`, ...(batches.length ? batches.map((b) => b.group) : [`${thermal} TEST SETUP`]), `POST-${vibration} TEST SETUP`];
};

/** The samples / batches (or ESS stages) photos start with */
export const defaultSamples = (content) => {
  if (content?.family === "ess") return essStages(content);
  const batches = reportBatches(content);
  if (batches.length) return batches.map((b) => b.group);
  const serials = (content?.euts || []).flatMap((e) => String(e.serialNo || "").split(/[,;]/)).map((s) => s.trim()).filter(Boolean);
  return [...new Set(serials)].map((s) => `Sample Serial Number: ${s}`);
};

/** The samples in print order: the report's list, plus any group a photo already has */
export const samplesOf = (content, photos = []) => {
  const saved = content?.photoSamples?.length ? content.photoSamples : defaultSamples(content);
  const extra = photos.filter(isReportPhoto).map((p) => (p.group || "").trim()).filter(Boolean);
  // every batch has its place (a list saved before the report had batches gets them too); a
  // batch no longer in Table 03 stays only while it has photos
  const batches = reportBatches(content).map((b) => b.group);
  const base = saved.filter((s) => batchOfGroup(s) == null || batches.includes(s) || extra.includes(s));
  const missing = batches.filter((g) => !base.includes(g));
  // added before the post-vibration stage of an ESS report, else at the end
  const at = base.findIndex((s) => /^POST/i.test(s));
  const list = at >= 0 ? [...base.slice(0, at), ...missing, ...base.slice(at)] : [...base, ...missing];
  return [...new Set([...list, ...extra])];
};

/** Table 02 rows as the builder edits them */
export const eutRowsOf = (eutRows = []) =>
  eutRows.map((e) => ({
    nomenclature: e.nomenclature || "",
    qty: String(e.qty ?? ""),
    partNo: e.partNo || "",
    modelNo: e.modelNo || "",
    serialNo: e.serialNo || "",
  }));

/** The family of a test from its category / name */
export const familyOf = (category = "", name = "") => {
  const c = `${category} ${name}`.toLowerCase();
  if (/\bess\b|environmental stress/.test(c)) return "ess";
  if (/salt|fog/.test(c)) return "saltfog";
  if (/(thermal|temperature|temp\.?) shock/.test(c) && !/vib/.test(c)) return "thermal"; // a chamber test, not a shaker one
  if (/\bvib|vibration|shock|bump|\brv ?\d?\b/.test(c)) return "vibration";
  if (/drop|toppl/.test(c)) return "mechanical";
  if (/ip tests|\bip ?[0-6x][0-9x]\b|\bipx|ingress|dust|rain|immersion|water test|drip|jet/.test(c)) return "ip";
  if (/thermal|temperature|cold|damp heat|humidity|altitude|cath|tropical|mixed gas|chemical|fluid|dry heat|heat|burn.?in|\btc\b/.test(c)) return "thermal";
  return "general";
};

// The kind of a test row: its name first, as the category of an ESS row is only "ESS"
const kindOfTest = (t) => {
  const byName = familyOf("", t.testName);
  return byName === "general" ? familyOf(t.testCategory, "") : byName;
};
const sameName = (s) => testTitle(s).replace(/[^A-Z0-9]+/g, "");
const labelOf = (t) => (String(t.testName || "").match(/\b(pre|post)(?=\b|[-_\s])/i)?.[1] || "").toLowerCase();

// Where the ESS runs are: [first, last] of each "pre-vibration, thermal cycling (one or more
// batches), post-vibration"
const essRuns = (tests) => {
  const kinds = tests.map(kindOfTest);
  const runs = [];
  for (let i = 0; i < tests.length; i++) {
    let k = i;
    const take = (kind, label) => {
      const from = k;
      while (k < tests.length && kinds[k] === kind && (label === undefined || labelOf(tests[k]) === label)) k += 1;
      return k > from;
    };
    if (take("vibration", "pre") && take("thermal") && take("vibration", "post")) {
      runs.push([i, k - 1]);
      i = k - 1;
    }
  }
  return runs;
};

/**
 * Are the rows of a report one ESS test: vibration, thermal cycling (batches), vibration again?
 * Written as pre- / post-vibration (also run after run), or the same vibration test before and
 * after. Anything else beside it (a vibration test of its own...) makes it a sequence.
 */
export const isEssReport = (tests = []) => {
  const kinds = tests.map(kindOfTest);
  if (tests.length < 3 || kinds.some((k) => !["vibration", "thermal"].includes(k))) return false;
  const thermalNames = new Set(tests.filter((t, i) => kinds[i] === "thermal").map((t) => sameName(t.testName)));
  if (thermalNames.size !== 1) return false;
  if (essRuns(tests).reduce((n, [a, b]) => n + b - a + 1, 0) === tests.length) return true;
  const vibration = tests.filter((t, i) => kinds[i] === "vibration");
  const steps = kinds.filter((k, i) => k !== kinds[i - 1]).join(" ");
  return steps === "vibration thermal vibration" && !vibration.some(labelOf) && new Set(vibration.map((t) => sameName(t.testName))).size === 1;
};

/** The layout family of a report of these test rows */
export const familyOfTests = (tests = [], category = "") => {
  const first = tests[0] || {};
  const one = familyOf(category || first.testCategory, first.testName);
  if (tests.length < 2) return one;
  if (isEssReport(tests)) return "ess";
  const kinds = new Set(tests.map(kindOfTest));
  if (kinds.size > 1) return "sequence";
  // two different thermal (or vibration) tests are no batches of one test
  const names = new Set(tests.map((t) => sameName(t.testName)));
  return names.size > 1 && ["thermal", "vibration"].includes([...kinds][0]) ? "sequence" : one;
};

// "THERMAL CYCLING, RANDOM VIBRATION AND ENVIRONMENTAL STRESS SCREENING"
const sequenceTitle = (tests) => {
  const runs = essRuns(tests);
  const names = tests.map((t, i) =>
    /\bess\b/i.test(t.testCategory || "") || runs.some(([a, b]) => i >= a && i <= b) ? FAMILIES.ess.title : testTitle(t.testName)
  );
  const list = [...new Set(names.filter(Boolean))];
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} AND ${list[list.length - 1]}` : list[0] || "";
};
const titleFor = (family, tests) =>
  family === "sequence" ? sequenceTitle(tests) : FAMILIES[family]?.title || testTitle(tests[0]?.testName);

// IP code in a test name ("IP68", "IPX7", "IP6X")
const ipCodeOf = (text) => (String(text || "").toUpperCase().match(/\bIP ?([0-6X][0-9X])\b/) || [])[1];

/** Starting test specifications for a test, like the lab's reports */
export const specsFor = (testName = "") => {
  const t = testName.toLowerCase();
  const code = ipCodeOf(testName);
  if (/salt|fog/.test(t)) {
    return { title: "TEST SPECIFICATIONS", lines: "Salt solution: 5% ± 1%\nTemperature: 35°C ± 2°C\npH: 6.5 to 7.2\nDuration: " };
  }
  if (/dust/.test(t) || (code && code[0] !== "X" && code[1] === "X")) {
    return { title: `TEST SPECIFICATIONS (${code ? `IP${code}` : "IP6X"})`, lines: "Dust Type: Talcum powder\nDust Quantity: 02kg" };
  }
  if (/immersion|ipx7|ipx8/.test(t) || ["X7", "X8"].includes(code)) {
    return { title: `TEST SPECIFICATION (${code ? `IP${code}` : "IPX7"})`, lines: "Water Depth: 1meter\nImmersion Time: " };
  }
  if (/driving rain/.test(t)) return { title: "TEST PROCEDURE", lines: "Static Pressure: 200 kPa ± 15%\nDuration: " };
  if (/rain|drip|jet|water|ipx[1-6]/.test(t)) return { title: `TEST SPECIFICATION (${code ? `IP${code}` : "IPX5"})`, lines: "Nozzle: \nWater Flow Rate: \nDuration: " };
  return { title: "TEST SPECIFICATIONS", lines: "" };
};

const serialsText = (serials) => {
  const list = String(serials || "")
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 && list.length <= 3 ? list.join(", ") : "Refer Table-02";
};

/** Table 04 as {title, headers: [..], rows: [[..]]} from its text form ("a | b" per line) */
export const table3Of = (t) => {
  if (!t || !String(t.rows || "").trim()) return null;
  const split = (line) => line.split("|").map((x) => x.trim());
  return {
    title: t.title || "Table 04",
    headers: split(t.headers || ""),
    rows: String(t.rows)
      .split("\n")
      .filter((l) => l.trim())
      .map(split),
    serial: t.serial !== false, // the "S. No." first column
  };
};

/**
 * The report's own tables after Table 03, each { title, headers: "a | b", rows: "x | y" per line,
 * serial }: the list typed in the builder, else the family's starting table (Table 04).
 */
export const customTablesOf = (content) => (Array.isArray(content?.tables) ? content.tables : content?.table3 ? [content.table3] : []);

/** Table 03's first column: "sno" (1., 2. ...) or "batch" (Batch-01, Batch-02 ...; a batch report) */
export const firstColumnOf = (content) =>
  ["sno", "batch"].includes(content?.firstColumn) ? content.firstColumn : !isStaged(content) && reportBatches(content).length ? "batch" : "sno";

/**
 * What the report's text starts with: family, title, Table 03 rows (one per test, editable),
 * notes, Table 04 and graph note.
 * @param {Array} reportTests - from prepareReportData (testName, eutSerialNo, standard, remarks, duration, testCategory)
 * @param {string} category - the main test's category
 * @param {Array} eutRows - the EUTs of the report (for Table 04 of salt fog)
 */
export const defaultContent = (reportTests = [], category = "", eutRows = []) => {
  // Several test rows: batches of one test keep its layout; vibration + thermal cycling +
  // vibration is an ESS report; other different tests together are stages in their order
  const family = familyOfTests(reportTests, category);
  return fill({ family, rows: [] }, family, reportTests, eutRows);
};

// The specifications a row starts with; in a report of different tests only where there are any
const startingSpecs = (family, testName) => {
  if (!FAMILIES[family]?.specs) return {};
  const specs = specsFor(testName);
  return family !== "sequence" || specs.lines ? { specs } : {};
};

function fill(content, family, reportTests = [], eutRows = []) {
  const f = FAMILIES[family] || FAMILIES.general;
  return {
    ...content,
    family,
    // the test rows it was filled for (see fitToTests)
    testIds: reportTests.map((t) => t.id).filter(Boolean),
    profileMatch: PROFILE_MATCH,
    title: content.title || titleFor(family, reportTests),
    notes: f.notes,
    graphNote: f.graphNote,
    euts: eutRowsOf(eutRows),
    table3: f.table3
      ? {
          ...f.table3,
          rows:
            family === "saltfog"
              ? eutRows.map((e) => `${e.nomenclature || ""} | No Corrosion Observed`).join("\n")
              : f.table3.rows,
        }
      : null,
    rows: reportTests.map((t) => ({
      testId: t.id || null,
      eutSerial: family === "saltfog" ? "Refer Table-02" : serialsText(t.eutSerialNo),
      test: t.testName || "",
      kind: kindOfTest(t),
      profile: t.testProfile || t.standard || "", // the Test details profile, else the standard
      medium: "",
      duration: t.duration || "",
      observation: t.remarks || f.observation,
      ...startingSpecs(family, t.testName),
    })),
  };
}

/** A content (saved from the last draft, or being edited) fitted to another family */
export const withFamily = (content, family) => {
  const f = FAMILIES[family] || FAMILIES.general;
  const old = FAMILIES[content.family] || FAMILIES.general;
  const tests = (content.rows || []).map((r) => ({ testName: r.test }));
  // a title nobody changed follows the layout
  const ownTitle = content.title && ![titleFor(content.family, tests), testTitle(tests[0]?.testName)].includes(content.title);
  return {
    ...content,
    family,
    title: ownTitle || (content.title && family === content.family) ? content.title : titleFor(family, tests),
    // the stages of the other layout (those with photos or graphs stay, see samplesOf)
    photoSamples: family !== content.family && (family === "sequence" || content.family === "sequence") ? undefined : content.photoSamples,
    notes: !content.notes || content.notes === old.notes ? f.notes : content.notes,
    graphNote: !content.graphNote || content.graphNote === old.graphNote ? f.graphNote : content.graphNote,
    table3: content.table3 && String(content.table3.rows || "").trim() ? content.table3 : f.table3 ? { ...f.table3 } : content.table3 || null,
    rows: (content.rows || []).map((r) => ({
      ...r,
      observation: !r.observation || r.observation === old.observation ? f.observation : r.observation,
      ...(f.specs && !r.specs ? startingSpecs(family, r.test) : {}),
    })),
  };
};

/**
 * A saved content fitted to the test rows the report has now. The builder saves its work under
 * the report's first row: work started for that row alone, then opened with more rows ticked, has
 * only its own EUTs and its one line in Table 03. The rows it wasn't filled for are added; the
 * EUTs are filled again when nobody typed in them, else the ones not listed are added. Done once
 * per set of rows (content.testIds), so what is removed in the builder stays removed.
 * @returns {{ content: object, changed: string[] }} what was changed, to tell the user
 */
export const fitToTests = (content, reportTests = [], category = "", eutRows = [], allEutRows = []) => {
  const ids = reportTests.map((t) => t.id).filter(Boolean).map(String);
  if (ids.length < 2) return { content, changed: [], added: [] };
  const known = (content.testIds || (content.rows || []).map((r) => r.testId)).filter(Boolean).map(String);
  const added = ids.filter((id) => !known.includes(id));
  if (content.testIds && !added.length) return { content, changed: [], added };
  const changed = [];
  const fresh = defaultContent(reportTests, category, eutRows);
  let next = content;

  if (added.length) {
    const before = reportTests.filter((t) => known.includes(String(t.id)));
    // the layout picked from the rows it had follows the rows it has now
    if (fresh.family !== next.family && next.family === familyOfTests(before, before[0]?.testCategory || category)) {
      const auto = !next.title || next.title === titleFor(next.family, before);
      next = withFamily(next, fresh.family);
      if (auto) next = { ...next, title: fresh.title };
    }
    const place = (r) => ids.indexOf(String(r.testId));
    const rows = [...next.rows];
    for (const r of fresh.rows.filter((x) => added.includes(String(x.testId)))) {
      const at = rows.findIndex((x) => place(x) > place(r));
      rows.splice(at < 0 ? rows.length : at, 0, r);
    }
    next = { ...next, rows };
    changed.push(`Table 03: ${added.length} test row${added.length > 1 ? "s" : ""} added`);
  }

  const line = (e) => ["nomenclature", "qty", "partNo", "modelNo", "serialNo"].map((k) => String(e[k] ?? "").trim()).join("|");
  const fromJobCard = new Set(eutRowsOf(allEutRows).map(line));
  const saved = next.euts || [];
  const same = saved.map(line).sort().join("\n") === fresh.euts.map(line).sort().join("\n");
  if (!same && fresh.euts.length) {
    if (saved.every((e) => fromJobCard.has(line(e)))) {
      next = { ...next, euts: fresh.euts };
      changed.push("Table 02: EUTs filled again for all the test rows");
    } else if (added.length) {
      const have = new Set(saved.flatMap((e) => serialList(e.serialNo).map((x) => x.key)));
      const more = fresh.euts.filter((e) => {
        const list = serialList(e.serialNo);
        return list.length && !list.some((x) => have.has(x.key));
      });
      if (more.length) {
        next = { ...next, euts: [...saved, ...more] };
        changed.push(`Table 02: ${more.length} EUT row${more.length > 1 ? "s" : ""} added`);
      }
    }
  }
  return { content: { ...next, testIds: ids.map(Number) }, changed, added };
};

// The rows of Table 03 as tests, for the layout and the title they give
const testsOfRows = (rows) => rows.map((r) => ({ testName: r.test }));

/**
 * Table 03 in another order. The photos, test data tables and graphs of batches / stages follow it
 * (also when their list was saved in the old order), and so does a title nobody changed.
 */
export const withRowOrder = (content, rows) => {
  const auto = content.title && content.title === titleFor(content.family, testsOfRows(content.rows || []));
  const next = { ...content, rows, ...(auto ? { title: titleFor(content.family, testsOfRows(rows)) } : {}) };
  if (!content.photoSamples?.length) return next;
  const order = [...new Set(rows.filter((r) => r.testId).map((r) => batchGroup(r.testId)))];
  const listed = order.filter((g) => content.photoSamples.includes(g));
  let k = 0;
  return { ...next, photoSamples: content.photoSamples.map((s) => (listed.includes(s) ? listed[k++] : s)) };
};

/**
 * A saved content given other test rows, or the same in another order ("Tests in this report").
 * What was typed for the rows that stay is kept; rows added are filled from the job card. The
 * layout, title and Table 02 follow the rows unless someone changed them.
 * @param {{ tests: object[], euts: object[] }} before - reportTests and EUT rows it had until now
 * @returns {{ content: object, added: string[], removed: string[], eutsKept: boolean }} eutsKept:
 *   Table 02 was changed by hand, so rows of a removed test may still be in it
 */
export const arrangeTests = (content, reportTests = [], category = "", eutRows = [], before = { tests: [], euts: [] }) => {
  const ids = reportTests.map((t) => String(t.id));
  const had = before.tests.map((t) => String(t.id));
  const saved = content.rows || [];
  const added = ids.filter((id) => !saved.some((r) => String(r.testId) === id) && !had.includes(id));
  const removed = had.filter((id) => !ids.includes(id));
  const fresh = defaultContent(reportTests, category, eutRows);

  // a line typed without a test row goes with the line above it
  let last = null;
  const placed = saved.map((r) => ({ r, id: r.testId ? (last = String(r.testId)) : last }));
  const linesOf = (id) => {
    const own = placed.filter((x) => x.id === id).map((x) => x.r);
    return own.length ? own : added.includes(id) ? fresh.rows.filter((r) => String(r.testId) === id) : [];
  };
  const rows = [...placed.filter((x) => x.id === null).map((x) => x.r), ...ids.flatMap(linesOf)];

  let next = content;
  const old = { family: familyOfTests(before.tests, before.tests[0]?.testCategory || category) };
  const ownTitle = next.title && ![titleFor(next.family, before.tests), titleFor(next.family, testsOfRows(saved))].includes(next.title);
  if ((added.length || removed.length) && next.family === old.family && fresh.family !== next.family) next = withFamily(next, fresh.family);
  next = withRowOrder(next, rows);
  next = { ...next, title: ownTitle ? content.title : titleFor(next.family, reportTests), testIds: ids.map(Number) };
  const leftOut = [...new Set([...(content.leftOut || []).map(String), ...removed])].filter((id) => !ids.includes(id));
  if (leftOut.length || content.leftOut) next = { ...next, leftOut: leftOut.map(Number) };
  if (removed.length && next.photoSamples) next = { ...next, photoSamples: next.photoSamples.filter((s) => !removed.includes(batchOfGroup(s))) };

  const line = (e) => ["nomenclature", "qty", "partNo", "modelNo", "serialNo"].map((k) => String(e[k] ?? "").trim()).join("|");
  const text = (list) => eutRowsOf(list).map(line).sort().join("\n");
  const euts = next.euts || [];
  let eutsKept = false;
  if (!euts.length || text(euts) === text(before.euts)) next = { ...next, euts: fresh.euts };
  else if (added.length || removed.length) {
    eutsKept = true;
    const have = new Set(euts.flatMap((e) => serialList(e.serialNo).map((x) => x.key)));
    const more = fresh.euts.filter((e) => {
      const list = serialList(e.serialNo);
      return list.length && !list.some((x) => have.has(x.key));
    });
    if (added.length && more.length) next = { ...next, euts: [...euts, ...more] };
  }
  return { content: next, added, removed, eutsKept };
};
