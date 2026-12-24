import { useEffect, useState } from "react";
import axios from "axios";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import { Box, CircularProgress, Grid, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from "@mui/material";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { rupees } from "../test_feasibility_automation/rfqInboxHelpers";
import { HEADING, LEADS_API, errorOf } from "./leadHelpers";

const f = (d) => d.format("YYYY-MM-DD");
const PERIODS = {
  month: { label: "This month", dates: () => ({ from: f(dayjs().startOf("month")), to: f(dayjs()) }) },
  last: { label: "Last month", dates: () => ({ from: f(dayjs().subtract(1, "month").startOf("month")), to: f(dayjs().subtract(1, "month").endOf("month")) }) },
  year: { label: "This year", dates: () => ({ from: f(dayjs().startOf("year")), to: f(dayjs()) }) },
  all: { label: "All time", dates: () => ({ from: "", to: "" }) },
  custom: { label: "Choose dates" },
};
const pct = (r) => (r == null ? "–" : `${r}%`);

const Tile = ({ label, value, sub }) => (
  <Grid item xs={6} sm={4} md={2}>
    <Paper variant="outlined" sx={{ p: 1.5, height: "100%" }}>
      <Typography variant="caption" color="text.secondary" display="block">
        {label}
      </Typography>
      <Typography fontWeight={700} color={HEADING} sx={{ fontSize: "1.4rem" }}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {sub}
      </Typography>
    </Paper>
  </Grid>
);

const Panel = ({ title, note, children }) => (
  <Paper variant="outlined" sx={{ p: 1.5, height: "100%", minWidth: 0 }}>
    <Typography variant="subtitle1" fontWeight={700} color={HEADING}>
      {title}
    </Typography>
    {note && (
      <Typography variant="caption" color="text.secondary" display="block" mb={1}>
        {note}
      </Typography>
    )}
    <Box sx={{ overflowX: "auto", overflowY: "hidden" }}>{children}</Box>
  </Paper>
);

const Empty = () => (
  <Typography variant="body2" color="text.secondary">
    Nothing in this period.
  </Typography>
);

/** Leads of everyone, per person (Administration only; the server checks it too). */
export default function LeadsDashboard() {
  const [period, setPeriod] = useState("month");
  const [dates, setDates] = useState(PERIODS.month.dates());
  const [data, setData] = useState(null);

  useEffect(() => {
    let current = true;
    axios
      .get(`${LEADS_API}/dashboard`, { params: dates })
      .then((res) => current && setData(res.data))
      .catch((err) => current && toast.error(errorOf(err, "Could not load the dashboard")));
    return () => {
      current = false;
    };
  }, [dates]);

  const choose = (key) => {
    setPeriod(key);
    if (PERIODS[key].dates) setDates(PERIODS[key].dates());
  };

  if (!data) return <CircularProgress sx={{ m: 4 }} />;
  const t = data.totals;

  return (
    <Stack spacing={2} sx={{ textAlign: "left" }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
        <TextField select size="small" label="Period" value={period} onChange={(e) => choose(e.target.value)} sx={{ minWidth: 170 }}>
          {Object.entries(PERIODS).map(([k, p]) => (
            <MenuItem key={k} value={k}>
              {p.label}
            </MenuItem>
          ))}
        </TextField>
        {period === "custom" &&
          ["from", "to"].map((k) => (
            <TextField
              key={k}
              type="date"
              size="small"
              label={k === "from" ? "From" : "To"}
              value={dates[k]}
              onChange={(e) => setDates((d) => ({ ...d, [k]: e.target.value }))}
              InputLabelProps={{ shrink: true }}
            />
          ))}
      </Stack>

      <Grid container spacing={1} sx={{ ml: "-8px !important" }}>
        <Tile label="Leads captured" value={t.captured} sub={`${t.captured_email} enquiries · ${t.captured_team} added by the team`} />
        <Tile label="Follow-ups logged" value={t.followups} sub={`on ${t.leads_followed} leads`} />
        <Tile label="Converted" value={t.converted} sub={rupees(t.value)} />
        <Tile label="Not converted" value={t.not_converted} sub="with a reason" />
        <Tile label="Conversion rate" value={pct(t.rate)} sub="of the leads decided" />
        <Tile label="Open now" value={data.now.open} sub={`${data.now.overdue} overdue · ${data.now.never_followed} never followed up`} />
      </Grid>

      <Panel
        title="By person"
        note="Added = leads the person found. Follow-ups = what they logged. Converted, not converted and open = leads they handle. Email enquiries count for the person who handles them."
      >
        <Table size="small" sx={{ minWidth: 860 }}>
          <TableHead>
            <TableRow>
              {["Person", "Added", "Follow-ups", "Leads followed up", "Converted", "Not converted", "Conversion rate", "Order value", "Open now", "Overdue now"].map((h, i) => (
                <TableCell key={h} align={i ? "right" : "left"} sx={{ fontWeight: 700 }}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {data.people.map((p) => (
              <TableRow key={p.id ?? "nobody"} hover>
                <TableCell>
                  {p.name}
                  <Typography variant="caption" color="text.secondary" display="block">
                    {p.department}
                  </Typography>
                </TableCell>
                <TableCell align="right">{p.captured}</TableCell>
                <TableCell align="right">{p.followups}</TableCell>
                <TableCell align="right">{p.leads_followed}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 700 }}>
                  {p.converted}
                </TableCell>
                <TableCell align="right">{p.not_converted}</TableCell>
                <TableCell align="right">{pct(p.rate)}</TableCell>
                <TableCell align="right">{rupees(p.value)}</TableCell>
                <TableCell align="right">{p.open}</TableCell>
                <TableCell align="right" sx={{ color: p.overdue ? "error.main" : undefined, fontWeight: p.overdue ? 700 : 400 }}>
                  {p.overdue}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <Grid container spacing={2} sx={{ ml: "-16px !important" }}>
        <Grid item xs={12} md={6}>
          <Panel title="Month by month">
            {data.months.length ? (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.months.map((m) => ({ ...m, name: dayjs(`${m.month}-01`).format("MMM YY") }))} barGap={2}>
                  <CartesianGrid stroke="#e6e5e1" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} width={36} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="captured" name="Captured" fill="#2a78d6" radius={[3, 3, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="followups" name="Follow-ups" fill="#eb6834" radius={[3, 3, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="converted" name="Converted" fill="#1baf7a" radius={[3, 3, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Empty />
            )}
          </Panel>
        </Grid>
        <Grid item xs={12} md={6}>
          <Panel title="Why leads did not convert">
            {data.reasons.length ? (
              <Table size="small">
                <TableBody>
                  {data.reasons.map((r) => (
                    <TableRow key={r.name}>
                      <TableCell>{r.name}</TableCell>
                      <TableCell align="right">{r.value}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty />
            )}
          </Panel>
        </Grid>
        <Grid item xs={12}>
          <Panel title="Where leads come from">
            {data.sources.length ? (
              <Table size="small" sx={{ minWidth: 560 }}>
                <TableHead>
                  <TableRow>
                    {["Found through", "Captured", "Converted", "Not converted", "Conversion rate", "Order value"].map((h, i) => (
                      <TableCell key={h} align={i ? "right" : "left"} sx={{ fontWeight: 700 }}>
                        {h}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.sources.map((s) => (
                    <TableRow key={s.source}>
                      <TableCell>{s.source}</TableCell>
                      <TableCell align="right">{s.captured}</TableCell>
                      <TableCell align="right">{s.converted}</TableCell>
                      <TableCell align="right">{s.not_converted}</TableCell>
                      <TableCell align="right">{pct(s.rate)}</TableCell>
                      <TableCell align="right">{rupees(s.value)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty />
            )}
          </Panel>
        </Grid>
      </Grid>
    </Stack>
  );
}
