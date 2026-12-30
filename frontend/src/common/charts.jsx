// The charts shared by the dashboards and the run hours pages: one look, colours and behaviour.
import { useState } from "react";
import { Box, IconButton, Paper, Stack, Typography, useMediaQuery, useTheme } from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Same validated colours as the Enquiry dashboard, always in this order
export const SERIES = { first: "#2a78d6", second: "#eb6834" };
const GRID = "#e6e5e1";
const INK = "#52514e";
const tick = { fontSize: 12, fill: INK };
const hover = { fill: "rgba(0,0,0,0.04)" };
const legend = (value) => <span style={{ color: INK, fontSize: 13 }}>{value}</span>;
const plain = (v) => Number(v).toLocaleString("en-IN");
// no-break spaces: the graph wraps labels at a space
const short = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1).trim()}…` : String(s)).replace(/ /g, "\u00a0");

export function Panel({ title, note, children }) {
  return (
    <Paper variant="outlined" sx={{ p: 1.5, height: "100%", minWidth: 0 }}>
      <Typography variant="subtitle1" fontWeight={700} color="#003366">
        {title}
      </Typography>
      {note && (
        <Typography variant="caption" color="text.secondary" display="block">
          {note}
        </Typography>
      )}
      <Box mt={1}>{children}</Box>
    </Paper>
  );
}

export const Nothing = () => (
  <Typography variant="body2" color="text.secondary">
    Nothing in this period.
  </Typography>
);

/**
 * Horizontal bars, one or two series, with the value at the end of each bar.
 * data: [{ name, ...values }] in the order to show; series: [{ key, name, color }].
 * A long list has pages; the scale stays the same on all of them, so bars can be compared.
 */
export function HorizontalBars({ data, series, format = plain, perPage = 10, keepZeros = false }) {
  const small = useMediaQuery(useTheme().breakpoints.down("sm"));
  const [page, setPage] = useState(0);
  const has = (d) => series.some((s) => d[s.key] > 0);
  const rows = keepZeros ? data || [] : (data || []).filter(has);
  if (!rows.some(has)) return <Nothing />;
  const pages = Math.ceil(rows.length / perPage);
  const current = Math.min(page, pages - 1); // the list may have got shorter
  const start = current * perPage;
  const two = series.length > 1;
  const max = Math.max(...rows.flatMap((d) => series.map((s) => Number(d[s.key]) || 0)));
  return (
    <>
      <ResponsiveContainer width="100%" height={(pages > 1 ? perPage : rows.length) * (two ? 40 : 30) + (two ? 44 : 16)}>
        <BarChart data={rows.slice(start, start + perPage)} layout="vertical" margin={{ top: 0, right: 64, bottom: 0, left: 0 }} barGap={2}>
          <XAxis type="number" hide domain={[0, max]} />
          <YAxis
            type="category"
            dataKey="name"
            width={small ? 125 : 175}
            interval={0}
            tickFormatter={(v) => short(v, small ? 13 : 19)}
            tick={tick}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip cursor={hover} formatter={(v, name) => [format(v), name]} />
          {two && <Legend formatter={legend} />}
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[0, 4, 4, 0]} maxBarSize={two ? 14 : 16}>
              <LabelList dataKey={s.key} position="right" formatter={(v) => (v > 0 || keepZeros ? format(v) : "")} style={{ fontSize: 11, fill: INK }} />
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
      {pages > 1 && (
        <Stack direction="row" alignItems="center" justifyContent="flex-end">
          <Typography variant="caption" color="text.secondary">
            {start + 1}–{Math.min(start + perPage, rows.length)} of {rows.length}
          </Typography>
          <IconButton size="small" aria-label="Previous bars" disabled={!current} onClick={() => setPage(current - 1)}>
            <ChevronLeftIcon fontSize="small" />
          </IconButton>
          <IconButton size="small" aria-label="Next bars" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
            <ChevronRightIcon fontSize="small" />
          </IconButton>
        </Stack>
      )}
    </>
  );
}

const axes = (unit) => [
  <CartesianGrid key="grid" vertical={false} stroke={GRID} />,
  <XAxis key="x" dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={14} />,
  <YAxis key="y" width={unit ? 52 : 34} unit={unit} allowDecimals={!!unit} tick={tick} tickLine={false} axisLine={false} />,
];

/** Columns over time. data: [{ label, ...values }] */
export function TimeBars({ data, series, unit, format = plain }) {
  if (!data?.some((d) => series.some((s) => d[s.key]))) return <Nothing />;
  return (
    <ResponsiveContainer width="100%" height={270}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
        {axes(unit)}
        <Tooltip cursor={hover} formatter={(v, name) => [format(v), name]} />
        {series.length > 1 && <Legend formatter={legend} />}
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={18} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** One line over time. data: [{ label, [dataKey] }] */
export function TimeLine({ data, dataKey, name, unit, format = plain }) {
  if (!data?.some((d) => d[dataKey])) return <Nothing />;
  return (
    <ResponsiveContainer width="100%" height={270}>
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        {axes(unit)}
        <Tooltip formatter={(v) => [format(v), name]} />
        <Line
          dataKey={dataKey}
          name={name}
          stroke={SERIES.first}
          strokeWidth={2}
          dot={data.length <= 31 ? { r: 4, fill: SERIES.first, stroke: "#fff", strokeWidth: 1 } : false}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
