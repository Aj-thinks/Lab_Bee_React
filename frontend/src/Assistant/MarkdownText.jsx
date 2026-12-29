import { Fragment } from "react";
import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";

// A small, safe Markdown view for the answers of Ask Lab Bee (no HTML is ever inserted):
// headings, paragraphs, lists, tables, code, bold and italic.

function inline(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|\b_[^_]+_\b)/g);
  return parts.map((p, i) => {
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(p))
      return (
        <Box key={i} component="code" sx={{ px: 0.5, borderRadius: 0.5, bgcolor: "action.hover", fontSize: "0.9em" }}>
          {p.slice(1, -1)}
        </Box>
      );
    if (/^(\*[^*]+\*|_[^_]+_)$/.test(p)) return <em key={i}>{p.slice(1, -1)}</em>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());
const isTableLine = (line) => /^\s*\|.*\|\s*$/.test(line);
const isDivider = (line) => /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-*:?\s*\|?\s*$/.test(line || "");

export function blocksOf(text) {
  const lines = String(text || "").split("\n");
  const blocks = [];
  let list = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const item = line.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/);
    if (item) {
      const type = item[1] ? "ul" : "ol";
      if (list?.type !== type) {
        list = { type, items: [], start: Number(item[2]) || 1 };
        blocks.push(list);
      }
      list.items.push(item[3]);
      continue;
    }
    // an empty line between two items doesn't end the list
    if (!line.trim()) continue;
    list = null;
    if (line.trim().startsWith("```")) {
      const code = [];
      while (i + 1 < lines.length && !lines[i + 1].trim().startsWith("```")) code.push(lines[(i += 1)]);
      i += 1; // the closing fence
      blocks.push({ type: "code", text: code.join("\n") });
    } else if (isTableLine(line) && isDivider(lines[i + 1])) {
      const rows = [];
      const head = cellsOf(line);
      i += 1;
      while (i + 1 < lines.length && isTableLine(lines[i + 1])) rows.push(cellsOf(lines[(i += 1)]));
      blocks.push({ type: "table", head, rows });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) blocks.push({ type: "hr" });
    else {
      const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
      blocks.push(heading ? { type: "h", text: heading[1] } : { type: "p", text: line });
    }
  }
  return blocks;
}

export default function MarkdownText({ text }) {
  return blocksOf(text).map((b, i) => {
    if (b.type === "h")
      return (
        <Typography key={i} variant="subtitle1" fontWeight={700} sx={{ mt: i ? 1.5 : 0, mb: 0.5 }}>
          {inline(b.text)}
        </Typography>
      );
    if (b.type === "hr") return <Box key={i} component="hr" sx={{ border: 0, borderTop: 1, borderColor: "divider", my: 1.5 }} />;
    if (b.type === "code")
      return (
        <Box key={i} component="pre" sx={{ my: 1, p: 1.5, borderRadius: 1, bgcolor: "action.hover", overflowX: "auto", fontSize: 13, whiteSpace: "pre-wrap" }}>
          {b.text}
        </Box>
      );
    if (b.type === "table")
      return (
        <Box key={i} sx={{ my: 1, overflowX: "auto", border: 1, borderColor: "divider", borderRadius: 1 }}>
          <Table size="small">
            <TableHead sx={{ bgcolor: "action.hover" }}>
              <TableRow>
                {b.head.map((c, j) => (
                  <TableCell key={j} sx={{ fontWeight: 700 }}>
                    {inline(c)}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {b.rows.map((row, r) => (
                <TableRow key={r} sx={{ "&:last-child td": { border: 0 } }}>
                  {b.head.map((_, j) => (
                    <TableCell key={j}>{inline(row[j] ?? "")}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      );
    if (b.type === "ul" || b.type === "ol")
      return (
        <Box key={i} component={b.type} start={b.type === "ol" ? b.start : undefined} sx={{ my: 0.75, pl: 3 }}>
          {b.items.map((it, j) => (
            <Typography key={j} component="li" sx={{ mb: 0.5, fontSize: 15 }}>
              {inline(it)}
            </Typography>
          ))}
        </Box>
      );
    return (
      <Typography key={i} sx={{ mb: 1, fontSize: 15 }}>
        {inline(b.text)}
      </Typography>
    );
  });
}
