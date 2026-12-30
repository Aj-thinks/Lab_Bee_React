import { useMemo, useState } from "react";
import dayjs from "dayjs";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { usePaged } from "../Dashboards/dashboardParts";

export const STATUS_COLORS = { open: "error", waiting_parts: "warning", under_repair: "info", closed: "success" };
export const fmt = (d) => (d ? dayjs(d).format("DD MMM YY, HH:mm") : "–");
export const hoursText = (h) => (h == null ? "–" : h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round((h / 24) * 10) / 10} days`);
export const chamberLabel = (c) => (c.chamber_id ? `${c.chamber_id} · ${c.chamber_name}` : c.chamber_name);

/** The breakdowns of a chamber, also those logged under a shared name ("VIB-01 & VIB-02"); newest first */
export function breakdownsOf(chamber, rows, chambers) {
  if (!chamber) return [];
  const same = new Set(chambers.filter((c) => c.id === chamber.id || c.machines.some((m) => chamber.machines.includes(m))).map((c) => c.id));
  return rows.filter((b) => same.has(b.chamber_id)).sort((a, b) => dayjs(b.failed_at).valueOf() - dayjs(a.failed_at).valueOf());
}

// Two breakdowns at the same time count once
function downHours(list) {
  const spans = list.map((b) => [dayjs(b.failed_at).valueOf(), dayjs(b.repaired_at || undefined).valueOf()]).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of spans) {
    if (b > end) {
      total += b - Math.max(a, end);
      end = b;
    }
  }
  return total / 3600000;
}

export function summaryOf(list) {
  const closed = list.filter((b) => b.status === "closed");
  const kinds = new Map();
  list.forEach((b) => kinds.set(b.category, (kinds.get(b.category) || 0) + 1));
  const top = [...kinds].sort((a, b) => b[1] - a[1])[0];
  return {
    count: list.length,
    open: list.length - closed.length,
    down: list.length ? downHours(list) : null,
    repair: closed.length ? closed.reduce((s, b) => s + b.downtime_hours, 0) / closed.length : null,
    last: list[0]?.failed_at || null,
    kind: top ? `${top[0]}${top[1] > 1 ? ` (${top[1]} times)` : ""}` : "",
  };
}

const Line = ({ label, value }) =>
  value ? (
    <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
      <b>{label}:</b> {value}
    </Typography>
  ) : null;

/** One earlier breakdown in full */
function PastBreakdown({ b, chamber, onOpen }) {
  return (
    <Paper variant="outlined" sx={{ p: 1.5, mb: 1, textAlign: "left" }}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" mb={0.5}>
        <Typography fontWeight={700}>{fmt(b.failed_at)}</Typography>
        <Chip size="small" color={STATUS_COLORS[b.status]} label={b.status_label} />
        <Chip size="small" variant="outlined" label={b.category} />
        <Typography variant="body2" color="text.secondary">
          {b.status === "closed" ? `down ${hoursText(b.downtime_hours)}, repaired ${fmt(b.repaired_at)}` : `down ${hoursText(b.downtime_hours)} so far`}
          {chamber && b.chamber_id !== chamber.id ? ` · logged under ${b.chamber_code || b.chamber_name}` : ""}
        </Typography>
        {onOpen && (
          <Button size="small" sx={{ ml: "auto" }} onClick={() => onOpen(b)}>
            Open
          </Button>
        )}
      </Stack>
      <Line label="What happened" value={b.symptom} />
      <Line label="Root cause" value={b.root_cause} />
      <Line label="Action taken" value={b.action_taken} />
      <Line label="Parts" value={b.parts.map((p) => `${p.part_name} × ${p.qty} (${p.action.toLowerCase()})`).join(", ")} />
      <Line label="Vendor" value={b.vendor} />
      <Line label="Job card" value={[b.jc_number, b.test_name].filter(Boolean).join(", ")} />
      <Line label="Documents" value={b.files?.map((f) => f.name).join(", ")} />
    </Paper>
  );
}

/** On the breakdown form: what happened to this chamber before */
export function PreviousBreakdowns({ chamber, list }) {
  const [all, setAll] = useState(false);
  if (!chamber) return null;
  if (!list.length) {
    return (
      <Typography variant="body2" color="text.secondary">
        No other breakdowns of {chamberLabel(chamber)}.
      </Typography>
    );
  }
  const s = summaryOf(list);
  return (
    <Accordion disableGutters variant="outlined">
      <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ textAlign: "left" }}>
        <Typography variant="body2">
          <b>
            {s.count} other breakdown{s.count > 1 ? "s" : ""} of {chamber.chamber_id || chamber.chamber_name}
          </b>
          , last on {dayjs(s.last).format("DD MMM YYYY")} ({list[0].category}: {list[0].symptom.slice(0, 80)}
          {list[0].symptom.length > 80 ? "…" : ""})
        </Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ maxHeight: 320, overflow: "auto" }}>
        {(all ? list : list.slice(0, 5)).map((b) => (
          <PastBreakdown key={b.id} b={b} chamber={chamber} />
        ))}
        {!all && list.length > 5 && (
          <Button size="small" onClick={() => setAll(true)}>
            Show all {list.length}
          </Button>
        )}
      </AccordionDetails>
    </Accordion>
  );
}

const Figure = ({ label, value }) => (
  <Paper variant="outlined" sx={{ px: 1.5, py: 1, flex: "1 1 130px" }}>
    <Typography variant="caption" color="text.secondary">
      {label}
    </Typography>
    <Typography fontWeight={700}>{value}</Typography>
  </Paper>
);

/** A chamber's whole history */
export function ChamberHistoryDialog({ chamber, list, note, onOpen, onReport, onClose }) {
  const s = summaryOf(list);
  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle fontWeight={700} sx={{ pr: 6 }}>
        Breakdowns of {chamberLabel(chamber)}
        <IconButton aria-label="Close" onClick={onClose} sx={{ position: "absolute", right: 8, top: 8 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack direction="row" gap={1} flexWrap="wrap" mb={2}>
          <Figure label="Breakdowns" value={s.count} />
          <Figure label="Open now" value={s.open} />
          <Figure label="Total downtime" value={hoursText(s.down)} />
          <Figure label="Average repair time" value={hoursText(s.repair)} />
          <Figure label="Most frequent" value={s.kind || "–"} />
        </Stack>
        {note && (
          <Typography variant="body2" color="text.secondary" mb={1}>
            {note}
          </Typography>
        )}
        {list.length ? list.map((b) => <PastBreakdown key={b.id} b={b} chamber={chamber} onOpen={onOpen} />) : <Typography color="text.secondary">No breakdowns recorded for this chamber.</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="inherit">
          Close
        </Button>
        <Button variant="contained" color="error" onClick={onReport}>
          Report a breakdown
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** One line per chamber; rows: the breakdowns that fit the filters of the page */
export function ByChamber({ rows, chambers, chamberId, onPick }) {
  const lines = useMemo(
    () =>
      chambers
        .map((c) => ({ chamber: c, own: rows.some((b) => b.chamber_id === c.id), ...summaryOf(breakdownsOf(c, rows, chambers)) }))
        // every chamber; a shared name ("VIB-01 & VIB-02") or an instrument only when something was logged under it
        .filter((l) => (chamberId ? l.chamber.id === chamberId : l.own || l.chamber.machines.length === 1))
        .sort((a, b) => b.open - a.open || b.count - a.count || (b.down || 0) - (a.down || 0) || chamberLabel(a.chamber).localeCompare(chamberLabel(b.chamber))),
    [rows, chambers, chamberId],
  );
  const { pageRows, pager } = usePaged(lines, 25);
  return (
    <>
      <TableContainer sx={{ maxHeight: 560 }}>
        <Table stickyHeader size="small" sx={{ minWidth: 860 }}>
          <TableHead>
            <TableRow sx={{ "& th": { bgcolor: "#476f95", color: "whitesmoke", fontWeight: 700 } }}>
              <TableCell>Chamber</TableCell>
              <TableCell align="right">Breakdowns</TableCell>
              <TableCell align="right">Open now</TableCell>
              <TableCell align="right">Total downtime</TableCell>
              <TableCell align="right">Average repair</TableCell>
              <TableCell>Last breakdown</TableCell>
              <TableCell>Most frequent kind</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {pageRows.map((l) => (
              <TableRow key={l.chamber.id} hover sx={{ cursor: "pointer", ...(l.count ? {} : { "& td": { color: "text.secondary" } }) }} onClick={() => onPick(l.chamber)}>
                <TableCell>
                  <Typography variant="body2" fontWeight={700}>
                    {l.chamber.chamber_id || l.chamber.chamber_name}
                  </Typography>
                  {l.chamber.chamber_id && <Typography variant="caption">{l.chamber.chamber_name}</Typography>}
                </TableCell>
                <TableCell align="right">{l.count}</TableCell>
                <TableCell align="right">{l.open ? <Chip size="small" color="error" label={l.open} /> : 0}</TableCell>
                <TableCell align="right">{hoursText(l.down)}</TableCell>
                <TableCell align="right">{hoursText(l.repair)}</TableCell>
                <TableCell>{fmt(l.last)}</TableCell>
                <TableCell>{l.kind || "–"}</TableCell>
                <TableCell>
                  <Button size="small">History</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box>{pager}</Box>
    </>
  );
}
