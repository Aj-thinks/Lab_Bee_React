import { FormControl, InputLabel, MenuItem, Select, Stack } from "@mui/material";
import DateRangeFilter from "./DateRangeFilter";
import { MONTHS } from "../test_feasibility_automation/rfqInboxHelpers";

export const ALL_TIME = { year: "all", month: "all", range: null };

/**
 * Year and month, or a date range (which is used instead of them).
 * value: {year: "all" | 2026, month: "all" | 1-12, range: null | {startDate, endDate}},
 * as taken by dateInPeriod() and periodDates(). years: the years to choose from.
 */
export default function PeriodFilter({ value, years, onChange, children }) {
  const { year, month, range } = value;
  return (
    <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
      <FormControl size="small" sx={{ minWidth: 120 }} disabled={!!range}>
        <InputLabel>Year</InputLabel>
        <Select label="Year" value={year} onChange={(e) => onChange({ ...value, year: e.target.value, month: e.target.value === "all" ? "all" : month })}>
          <MenuItem value="all">All years</MenuItem>
          {years.map((y) => (
            <MenuItem key={y} value={y}>
              {y}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <FormControl size="small" sx={{ minWidth: 140 }} disabled={!!range || year === "all"}>
        <InputLabel>Month</InputLabel>
        <Select label="Month" value={month} onChange={(e) => onChange({ ...value, month: e.target.value })}>
          <MenuItem value="all">All months</MenuItem>
          {MONTHS.map((m, i) => (
            <MenuItem key={m} value={i + 1}>
              {m}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <DateRangeFilter onClickDateRangeSelectDoneButton={(r) => onChange({ ...value, range: r || null })} onClickDateRangeSelectClearButton={() => onChange({ ...value, range: null })} />
      {children}
    </Stack>
  );
}
