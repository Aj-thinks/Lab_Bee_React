import { Grid } from "@mui/material";
import { HorizontalBars, Panel, SERIES, TimeBars, TimeLine } from "../common/charts";

const hours = (v) => `${Number(v).toLocaleString("en-IN")}\u00a0h`;
const percent = (v) => `${v}%`;
const PER = { day: "each day", week: "each week, by its first day", month: "each month" };
const RUN = { name: "Run hours", color: SERIES.first };
const BOOKED = { name: "Booked hours", color: SERIES.second };

/** The graphs of the run hours pages (TS1 and TS2). chambers: the rows of the table; charts: from the server */
export default function RunHoursCharts({ chambers, charts, all }) {
  const highest = (value) => [...chambers].sort((a, b) => value(b) - value(a));
  const { unit, overTime = [], byTest = [] } = charts || {};
  // the server's graphs are of all chambers of the page, also while the search narrows the table
  const whole = all ? "" : " Of all chambers shown, not only the ones searched for.";
  const panels = [
    [
      "Run hours and booked hours by chamber",
      "Hours tests ran, beside the hours booked in the slot booking. The highest first.",
      <HorizontalBars
        data={highest((c) => Math.max(c.totalRunHours, c.bookedHours))}
        series={[
          { ...RUN, key: "totalRunHours" },
          { ...BOOKED, key: "bookedHours" },
        ]}
        format={hours}
      />,
    ],
    [
      "Utilization by chamber",
      "Share of the period the chamber was running. The highest first.",
      <HorizontalBars data={highest((c) => c.utilizationPercent)} series={[{ key: "utilizationPercent", name: "Utilization", color: SERIES.first }]} format={percent} />,
    ],
    [
      "Run hours and booked hours over time",
      `All chambers together, ${PER[unit] || ""}.${whole}`,
      <TimeBars
        data={overTime}
        series={[
          { ...RUN, key: "run" },
          { ...BOOKED, key: "booked" },
        ]}
        unit="h"
        format={hours}
      />,
    ],
    [
      "Average utilization over time",
      `All chambers together, ${PER[unit] || ""}.${whole}`,
      <TimeLine data={overTime} dataKey="utilization" name="Utilization" unit="%" format={percent} />,
    ],
    ["Run hours by test", `The tests that kept the chambers busy longest.${whole}`, <HorizontalBars data={byTest} series={[{ ...RUN, key: "hours" }]} format={hours} />],
  ];
  return (
    <Grid container spacing={2} sx={{ mb: 3, textAlign: "left" }}>
      {panels.map(([title, note, chart], i) => (
        <Grid item xs={12} lg={i === panels.length - 1 ? 12 : 6} key={title}>
          <Panel title={title} note={note}>
            {chart}
          </Panel>
        </Grid>
      ))}
    </Grid>
  );
}
