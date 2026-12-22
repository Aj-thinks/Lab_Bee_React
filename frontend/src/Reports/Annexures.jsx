/**
 * Attachments of a report (annexures), e.g. the list of sample serial numbers when Table 02 says
 * "Refer Annexure-1". Added in the report builder (Logo, Graphs & Attachments step), kept on the
 * server in the "annex" phase, and printed at the end of the report in the order listed, each on
 * a new page under "ANNEXURE-1", "ANNEXURE-2"... and its title:
 *  - an image: as sharp as it was uploaded, fitted to the page;
 *  - a Word file: put in exactly as it is (see embeddedDocuments.js);
 *  - an Excel / CSV file: every sheet with data, as a table (the first row is the header row,
 *    repeated on every page), so it can still be edited in Word.
 */

import * as XLSX from "xlsx";
import { AlignmentType, ImageRun, Paragraph, TableCell, TableRow, TextRun, VerticalAlign, WidthType } from "docx";
import { createCaptionParagraph, createDataTable, fitInBox } from "./Report_Functions/docxHelpers";
import { documentMarker, isDocxDataUrl } from "./Report_Functions/embeddedDocuments";

// the room left on a page under the two heading lines (pixels at 96 dpi)
const BOX = { portrait: { w: 640, h: 760 }, landscape: { w: 940, h: 450 } };
const MAX_ROWS = 5000; // per sheet: a bigger sheet is cut, with a note

export const isAnnexSheet = (p) => /spreadsheet|ms-excel|text\/csv/i.test(p?.mime || "");
const isImage = (p) => /^image\//.test(p?.mime || "");

/** "Serial numbers.xlsx" -> "Serial numbers" */
export const annexTitle = (p) => String(p?.caption || "").trim() || String(p?.name || "Attachment").replace(/\.[^.]+$/, "");

const run = (text, opts = {}) => new TextRun({ text: String(text ?? ""), font: "Calibri", color: "000000", ...opts });

const titleLines = (n, title) => [
  // as "APPENDIX-A" above the photos
  createCaptionParagraph(`ANNEXURE-${n}`, { alignment: AlignmentType.RIGHT, size: 24, keepNext: true }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    keepNext: true,
    spacing: { before: 120, after: 160 },
    children: [run(title.toUpperCase(), { bold: true, underline: {}, size: 22 })],
  }),
];

const bytesOf = (dataUrl) => {
  const bin = atob(String(dataUrl).split(",")[1] || "");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/**
 * The sheets of an Excel / CSV attachment with data: [{ name, rows: string[][], cut }]
 * (an Excel file's values as Excel shows them, a CSV's as written; empty rows and empty columns
 * at the right left out)
 */
export const sheetsOf = (p) => {
  const bytes = bytesOf(p.dataUrl);
  // a CSV's values as written (raw): "001" stays 001, a date stays as typed
  const book = /csv/i.test(p.mime)
    ? XLSX.read(new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, ""), { type: "string", raw: true })
    : XLSX.read(bytes, { type: "array" });
  return book.SheetNames.map((name) => {
    const all = XLSX.utils
      .sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: "", blankrows: false })
      .map((r) => r.map((v) => String(v ?? "").trim()))
      .filter((r) => r.some(Boolean));
    const width = all.reduce((w, r) => Math.max(w, r.reduce((last, v, i) => (v ? i + 1 : last), 0)), 0);
    const rows = all.map((r) => Array.from({ length: width }, (_, i) => r[i] || ""));
    return { name, rows: rows.slice(0, MAX_ROWS), cut: rows.length > MAX_ROWS ? rows.length : 0 };
  }).filter((s) => s.rows.length);
};

const sheetTable = (rows) => {
  const cols = rows[0].length;
  const size = cols > 10 ? 16 : cols > 6 ? 18 : 20; // 8 / 9 / 10 pt
  const cell = (text, header) =>
    new TableCell({
      verticalAlign: VerticalAlign.CENTER,
      width: { size: Math.floor(100 / cols), type: WidthType.PERCENTAGE },
      margins: { top: 20, bottom: 20, left: 60, right: 60 },
      shading: header ? { fill: "D9D9D9" } : undefined,
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [run(text, { size, bold: header })] })],
    });
  return createDataTable(
    rows.map(
      (r, i) =>
        new TableRow({
          // the header row again at the top of every page
          tableHeader: i === 0,
          cantSplit: true,
          children: r.map((v) => cell(v, i === 0)),
        })
    )
  );
};

/**
 * @param {object} reportConfig - photos: every file of the report, with its data (dataUrl)
 * @param {string[]} embeds - collects the Word files to put in (shared with the graphs)
 * @returns {Array<{ landscape: boolean, newPage: boolean, document: boolean, children: Array }>}
 */
export const annexBlocks = (reportConfig, embeds = []) => {
  const files = (reportConfig?.photos || []).filter((p) => p.phase === "annex" && p.dataUrl);
  return files.map((f, i) => {
    const landscape = f.layout === "landscape";
    const children = titleLines(i + 1, annexTitle(f));
    let document = false;
    const unreadable = (what) =>
      children.push(createCaptionParagraph(`The attachment "${f.name || ""}" could not be read. ${what}`, { color: "FF0000" }));
    if (isImage(f)) {
      const box = BOX[landscape ? "landscape" : "portrait"];
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 100, after: 100 },
          children: [new ImageRun({ data: f.dataUrl, transformation: fitInBox({ width: f.width, height: f.height }, box.w, box.h) })],
        })
      );
    } else if (isAnnexSheet(f)) {
      try {
        const sheets = sheetsOf(f);
        if (!sheets.length) children.push(createCaptionParagraph(`"${f.name || ""}" has no data.`, { bold: false, color: "FF0000" }));
        sheets.forEach((s, k) => {
          if (sheets.length > 1) children.push(createCaptionParagraph(s.name, { keepNext: true, before: k ? 240 : 100 }));
          children.push(sheetTable(s.rows));
          if (s.cut) children.push(createCaptionParagraph(`Only the first ${MAX_ROWS} of ${s.cut} rows are printed.`, { bold: false, color: "FF0000" }));
        });
      } catch (err) {
        console.error("Attachment sheet:", err);
        unreadable("Open it in Excel, save it again as .xlsx and upload it again.");
      }
    } else if (isDocxDataUrl(f.dataUrl)) {
      children.push(documentMarker(embeds.length, f.name));
      embeds.push(f.dataUrl);
      document = true;
    } else {
      unreadable("Open it in Word, save it as .docx and upload it again.");
    }
    return { landscape, newPage: true, document, children };
  });
};
