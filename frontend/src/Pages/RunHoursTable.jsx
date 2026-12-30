import { useMemo, useState } from "react";
import {
  Box,
  Chip,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableRow,
  TableSortLabel,
  Tooltip,
  Typography,
} from "@mui/material";
import dayjs from "dayjs";
import { usePaged } from "../JC/Dashboards/dashboardParts";
import { LEVELS, sumOf } from "./RunHoursHelp";

const num = (v) => Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 });
const Faint = ({ children }) => (
  <Box component="span" sx={{ color: "text.disabled" }}>
    {children}
  </Box>
);
const Hours = ({ v, bold }) =>
  v ? (
    <Box component="span" sx={bold ? { fontWeight: 700 } : undefined}>
      {num(v)} h
    </Box>
  ) : (
    <Faint>–</Faint>
  );
const month = (d) => (d ? dayjs(d).format("MMM YYYY") : <Faint>–</Faint>);

/** A bar for the percentage, its value and its level */
function Utilization({ row, periodHours }) {
  const level = LEVELS.find((l) => l.key === row.utilizationLevel) || LEVELS[LEVELS.length - 1];
  return (
    <Tooltip title={sumOf(row, periodHours)}>
      <Stack direction="row" alignItems="center" gap={1}>
        <Box sx={{ flex: 1, minWidth: 70, height: 8, borderRadius: 4, bgcolor: "#e8edf2", overflow: "hidden" }}>
          <Box sx={{ width: `${Math.min(row.utilizationPercent, 100)}%`, minWidth: row.busyHours ? 3 : 0, height: "100%", bgcolor: level.color }} />
        </Box>
        <Typography variant="body2" fontWeight={700} sx={{ width: 48, textAlign: "right" }}>
          {row.utilizationPercent}%
        </Typography>
        <Chip
          size="small"
          label={level.key}
          sx={{ width: 56, height: 20, fontSize: 11, fontWeight: 700, color: level.color, bgcolor: `${level.color}1a`, "& .MuiChip-label": { px: 0.5 } }}
        />
      </Stack>
    </Tooltip>
  );
}

/** The chambers with their figures; sorted by a click on a heading */
export default function RunHoursTable({ rows, summary, ts2 }) {
  const [sort, setSort] = useState({ key: "totalRunHours", desc: true });
  const [idle, setIdle] = useState(true);
  const periodHours = summary?.dateRange?.availableHours;

  const columns = useMemo(
    () => [
      { key: "utilizationPercent", label: "Utilization", width: 215, cell: (r) => <Utilization row={r} periodHours={periodHours} /> },
      { key: "totalRunHours", label: "Run hours", right: true, sum: true, cell: (r) => <Hours v={r.totalRunHours} bold /> },
      {
        key: "bookedHours",
        label: "Booked hours",
        right: true,
        sum: true,
        cell: (r) =>
          r.bookedHours ? (
            <Tooltip title={`${r.bookings} booking(s), ${r.bookedPercent}% of the period`}>
              <span>
                <Hours v={r.bookedHours} />
              </span>
            </Tooltip>
          ) : (
            <Faint>–</Faint>
          ),
      },
      { key: "totalTests", label: "Tests", right: true, cell: (r) => r.totalTests || <Faint>–</Faint> },
      { key: "avgTestDuration", label: "Average test", right: true, cell: (r) => <Hours v={r.avgTestDuration} /> },
      { key: "avgRunHoursPerMonth", label: "Hours a month", right: true, cell: (r) => <Hours v={r.avgRunHoursPerMonth} /> },
      ...(ts2
        ? []
        : [
            {
              key: "downtimeHours",
              label: "Downtime",
              right: true,
              sum: true,
              cell: (r) =>
                r.downtimeHours ? (
                  <Tooltip title={`${r.breakdowns} breakdown(s)`}>
                    <Box component="span" sx={{ color: "error.main", fontWeight: 700 }}>
                      {num(r.downtimeHours)} h
                    </Box>
                  </Tooltip>
                ) : (
                  <Faint>–</Faint>
                ),
            },
            {
              key: "availabilityPercent",
              label: "Availability",
              right: true,
              cell: (r) => (r.availabilityPercent == null ? <Faint>–</Faint> : `${r.availabilityPercent}%`),
            },
          ]),
      {
        key: "lastTestDate",
        label: "Last test",
        cell: (r) =>
          r.firstTestDate ? (
            <Tooltip title={`First test in this period: ${dayjs(r.firstTestDate).format("MMM YYYY")}`}>
              <span>{month(r.lastTestDate)}</span>
            </Tooltip>
          ) : (
            month(null)
          ),
      },
    ],
    [ts2, periodHours],
  );

  const isIdle = (r) => !r.totalTests && !r.bookedHours && !r.downtimeHours;
  const idleCount = rows.filter(isIdle).length;
  const shown = useMemo(() => {
    const value = (r) => (sort.key === "name" ? r.name.toLowerCase() : (r[sort.key] ?? ""));
    return rows
      .filter((r) => idle || !isIdle(r))
      .sort((a, b) => {
        const [x, y] = [value(a), value(b)];
        return (x < y ? -1 : x > y ? 1 : 0) * (sort.desc ? -1 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true });
      });
  }, [rows, sort, idle]);
  const { pageRows, pager, toFirst } = usePaged(shown);
  const by = (key) => () => {
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "name" }));
    toFirst();
  };
  const heading = (key, label) => (
    <TableSortLabel active={sort.key === key} direction={sort.key === key && !sort.desc ? "asc" : "desc"} onClick={by(key)}>
      {label}
    </TableSortLabel>
  );

  return (
    <Paper variant="outlined" sx={{ textAlign: "left", overflow: "hidden" }}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" sx={{ px: 2, py: 1.5 }}>
        <Box flex={1} minWidth={200}>
          <Typography variant="subtitle1" fontWeight={700} color="#003366">
            Chamber details
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {shown.length} chamber{shown.length === 1 ? "" : "s"}. Click a heading to sort.
          </Typography>
        </Box>
        {idleCount > 0 && (
          <FormControlLabel
            control={<Switch size="small" checked={idle} onChange={(e) => setIdle(e.target.checked)} />}
            label={<Typography variant="body2">Show idle chambers ({idleCount})</Typography>}
          />
        )}
      </Stack>
      <TableContainer sx={{ maxHeight: 620 }}>
        <Table
          stickyHeader
          size="small"
          sx={{
            minWidth: ts2 ? 900 : 1080,
            "& th, & td": { whiteSpace: "nowrap", px: 1.25 },
            "& thead th": { bgcolor: "#eef3f8", color: "#003366", fontWeight: 700, py: 1.25, borderBottom: "2px solid #c9d6e2" },
            "& tbody td": { py: 1, borderColor: "#eef1f4", fontVariantNumeric: "tabular-nums" },
            // the chamber stays in view while the table is scrolled sideways
            "& th:first-of-type, & td:first-of-type": { position: "sticky", left: 0, zIndex: 1, bgcolor: "#fff" },
            "& thead th:first-of-type": { zIndex: 3, bgcolor: "#eef3f8" },
            "& tbody tr:hover td": { bgcolor: "#f6f9fc" },
          }}
        >
          <TableHead>
            <TableRow>
              <TableCell>{heading("name", "Chamber")}</TableCell>
              {columns.map((c) => (
                <TableCell key={c.key} align={c.right ? "right" : "left"} sx={c.width ? { minWidth: c.width } : undefined}>
                  {heading(c.key, c.label)}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {pageRows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Typography variant="body2" fontWeight={700} color={isIdle(r) ? "text.secondary" : "#003366"}>
                    {r.name}
                  </Typography>
                  {(!r.listed || (r.detail && r.detail !== r.name)) && (
                    <Typography variant="caption" color="text.secondary">
                      {r.listed ? r.detail : ts2 ? "Not in the slot booking list" : "Not in Chamber Specs"}
                    </Typography>
                  )}
                </TableCell>
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.right ? "right" : "left"}>
                    {c.cell(r)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          {shown.length > 1 && (
            <TableFooter>
              <TableRow
                sx={{
                  "& td": {
                    position: "sticky",
                    bottom: 0,
                    zIndex: 2,
                    bgcolor: "#f6f9fc",
                    color: "#003366",
                    fontWeight: 700,
                    fontSize: 14,
                    borderTop: "2px solid #c9d6e2",
                  },
                  "& td:first-of-type": { zIndex: 3, bgcolor: "#f6f9fc" },
                }}
              >
                <TableCell>Total of {shown.length} chambers</TableCell>
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.right ? "right" : "left"}>
                    {c.sum ? `${num(shown.reduce((s, r) => s + r[c.key], 0))} h` : ""}
                  </TableCell>
                ))}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </TableContainer>
      {pager}
    </Paper>
  );
}
