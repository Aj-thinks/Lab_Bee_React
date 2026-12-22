/**
 * Makes the Word user manual for TS1 test reports from the in-app help (REPORT_HELP in
 * src/components/help/reportHelp.js), so the manual and "How it works" always say the same.
 *
 *   node frontend/scripts/reportManual.js
 *
 * Writes public/manuals/TS1_Report_User_Manual.docx (downloaded from "How it works").
 * Run it again after changing the help text, and commit both.
 */
const path = require("path");
const fs = require("fs");

const FRONTEND = path.resolve(__dirname, "..");
require(require.resolve("sucrase/register", { paths: [FRONTEND] }));
const {
  AlignmentType,
  BorderStyle,
  Bookmark,
  Document,
  Footer,
  HeadingLevel,
  InternalHyperlink,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} = require(require.resolve("docx", { paths: [FRONTEND] }));
const { REPORT_HELP } = require(path.join(FRONTEND, "src/components/help/reportHelp.js"));
const { STAGE_TEXT, STAGE_HELP } = require(path.join(FRONTEND, "src/JC/ReportWorkflow/reportWorkflow.js"));

const OUT = path.join(FRONTEND, "public/manuals/TS1_Report_User_Manual.docx");
const FONT = "Calibri";
const NAVY = "003366";
const PAGE_W = 11906 - 2 * 1440; // A4 width less 1 inch margins (DXA)

const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const para = (text, opts = {}) =>
  new Paragraph({ spacing: { after: 120 }, ...opts, children: [new TextRun({ text, font: FONT, size: 22, ...(opts.run || {}) })] });

// "Reports team - prepare ..." -> "Reports team" in bold, then the rest
const bullet = (point) => {
  const at = point.indexOf(" - ");
  const lead = at > 0 && at < 70 ? point.slice(0, at) : "";
  const rest = lead ? point.slice(at + 3) : point;
  return new Paragraph({
    numbering: { reference: "points", level: 0 },
    spacing: { after: 80 },
    children: [
      ...(lead ? [new TextRun({ text: `${lead}: `, bold: true, font: FONT, size: 22 })] : []),
      new TextRun({ text: rest.charAt(0).toUpperCase() + rest.slice(1), font: FONT, size: 22 }),
    ],
  });
};

const border = { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" };
const cell = (text, width, header = false) =>
  new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders: { top: border, bottom: border, left: border, right: border },
    shading: header ? { type: ShadingType.CLEAR, fill: "DCE6F1", color: "auto" } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ children: [new TextRun({ text, bold: header, font: FONT, size: 20 })] })],
  });

const stageTable = () => {
  const widths = [2300, PAGE_W - 2300];
  const rows = Object.keys(STAGE_TEXT).map((k) => new TableRow({ cantSplit: true, children: [cell(STAGE_TEXT[k], widths[0]), cell(STAGE_HELP[k] || "", widths[1])] }));
  return new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: widths,
    rows: [new TableRow({ tableHeader: true, children: [cell("Stage", widths[0], true), cell("What it means / what to do", widths[1], true)] }), ...rows],
  });
};

// each section heading is a bookmark the contents list links to
const heading = (text, id) =>
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: id ? [new Bookmark({ id, children: [new TextRun({ text })] })] : [new TextRun({ text })] });
const SECTIONS = [...REPORT_HELP.sections.map((s) => s.heading), "Report stages at a glance"];
const contents = SECTIONS.map(
  (text, i) =>
    new Paragraph({
      spacing: { after: 80 },
      children: [new InternalHyperlink({ anchor: `s${i + 1}`, children: [new TextRun({ text, font: FONT, size: 22, color: "0563C1", underline: {} })] })],
    }),
);

const doc = new Document({
  creator: "Lab Bee",
  title: "Lab Bee - TS1 test reports: user manual",
  styles: {
    default: { document: { run: { font: FONT, size: 22 } } },
    paragraphStyles: [
      {
        id: "Heading1",
        name: "Heading 1",
        basedOn: "Normal",
        next: "Normal",
        quickFormat: true,
        run: { font: FONT, size: 30, bold: true, color: NAVY },
        paragraph: { spacing: { before: 360, after: 140 }, keepNext: true, keepLines: true, outlineLevel: 0 },
      },
      {
        id: "Title",
        name: "Title",
        basedOn: "Normal",
        run: { font: FONT, size: 56, bold: true, color: NAVY },
        paragraph: { spacing: { before: 0, after: 200 } },
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: "points",
        levels: [{ level: 0, format: LevelFormat.BULLET, text: "\u2022", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }],
      },
    ],
  },
  sections: [
    {
      properties: { page: { margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({ text: "Lab Bee - TS1 test reports: user manual    Page ", font: FONT, size: 18, color: "808080" }),
                new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: "808080" }),
              ],
            }),
          ],
        }),
      },
      children: [
        new Paragraph({ spacing: { before: 2400 } }),
        new Paragraph({ style: "Title", children: [new TextRun("TS1 Test Reports")] }),
        para("User manual for Lab Bee", { run: { size: 32, color: "404040" } }),
        para("BE Analytic Solutions LLP - Environmental Testing (TS1)", { run: { size: 24, color: "404040" } }),
        para(`Updated ${today}`, { run: { size: 22, color: "808080" }, spacing: { after: 600 } }),
        para(REPORT_HELP.summary),
        para(
          "The same text is in Lab Bee: How it works in the report builder, and the ? button on the job card and TS1 > Reports pages. When Lab Bee changes, this manual is made again from that text.",
          { run: { color: "404040" } },
        ),
        new Paragraph({ children: [new PageBreak()] }),
        heading("Contents"),
        ...contents,
        new Paragraph({ children: [new PageBreak()] }),
        ...REPORT_HELP.sections.flatMap((s, i) => [heading(s.heading, `s${i + 1}`), ...s.points.map(bullet)]),
        heading("Report stages at a glance", `s${SECTIONS.length}`),
        para("The chip on each report shows its stage. What each one means:"),
        stageTable(),
      ],
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, buf);
  console.log(`Written ${path.relative(process.cwd(), OUT)} (${Math.round(buf.length / 1024)} KB)`);
});
