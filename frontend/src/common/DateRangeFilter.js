import { useState } from "react";

import "react-date-range/dist/styles.css"; // main css file
import "react-date-range/dist/theme/default.css"; // theme css file

import { DateRangePicker } from "react-date-range";
import { addDays } from "date-fns";
import { Button, Grid, IconButton, TextField, Tooltip } from "@mui/material";
import ClearIcon from "@mui/icons-material/Clear";
import dayjs from "dayjs";

import "../css/dateRange.css";

const SHOWN = "DD-MM-YYYY";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A typed date as a Date, or null when it is not one (31-02-2026, half-typed...). Day first:
 * 1-12-2026, 01/12/26, 1 Dec 2026, 1.12.2026; also 2026-12-01.
 */
export const parseTypedDate = (text) => {
  let parts = String(text || "").trim().toLowerCase().split(/[\s./,-]+/);
  if (parts.length !== 3) return null;
  if (/^\d{4}$/.test(parts[0])) parts = parts.reverse();
  const [d, m, y] = parts;
  if (!/^\d{1,2}$/.test(d) || !/^(\d{2}|\d{4})$/.test(y)) return null;
  const month = /^\d{1,2}$/.test(m) ? Number(m) - 1 : m.length >= 3 ? MONTHS.indexOf(m.slice(0, 3)) : -1;
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const date = new Date(year, month, Number(d));
  return month >= 0 && date.getFullYear() === year && date.getMonth() === month && date.getDate() === Number(d) ? date : null;
};

const nextWeek = () => ({ startDate: new Date(), endDate: addDays(new Date(), 7), key: "selection" });
const NOTHING_TYPED = { from: "", to: "" };

/**
 * The date range button of every table and dashboard: the dates are picked on the calendar
 * or typed, and used on Done (or Enter in a field).
 */
export default function DateRangeFilter({
  onClickDateRangeSelectDoneButton,
  onClickDateRangeSelectClearButton,
}) {
  const [openDateRange, setOpenDateRange] = useState(false);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [date, setDate] = useState([nextWeek()]); // what the calendar shows

  const from = parseTypedDate(typed.from);
  const to = parseTypedDate(typed.to);
  const backwards = !!from && !!to && to < from;
  const ready = !!from && !!to && !backwards;

  const handleDateRangeChange = ({ selection }) => {
    setDate([selection]);
    setTyped({ from: dayjs(selection.startDate).format(SHOWN), to: dayjs(selection.endDate).format(SHOWN) });
  };

  const handleTyped = (field) => (e) => {
    const next = { ...typed, [field]: e.target.value };
    setTyped(next);
    const start = parseTypedDate(next.from);
    const end = parseTypedDate(next.to);
    // the calendar follows as soon as both dates are right
    if (start && end && start <= end) setDate([{ startDate: start, endDate: end, key: "selection" }]);
  };

  const clearSelectedDateRange = () => {
    setOpenDateRange(false);
    setDate([nextWeek()]);
    setTyped(NOTHING_TYPED);
    onClickDateRangeSelectClearButton();
  };

  const handleDone = () => {
    if (!ready) return;
    setTyped({ from: dayjs(from).format(SHOWN), to: dayjs(to).format(SHOWN) });
    onClickDateRangeSelectDoneButton({ startDate: from, endDate: to });
    setOpenDateRange(false);
  };

  const dateField = (field, label, value, problem) => (
    <TextField
      size="small"
      label={label}
      placeholder={SHOWN}
      value={typed[field]}
      onChange={handleTyped(field)}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        handleDone();
      }}
      InputLabelProps={{ shrink: true }}
      error={(!!typed[field] && !value) || !!problem}
      helperText={typed[field] && !value ? `Type it as ${SHOWN}` : problem || " "}
      sx={{ width: 180 }}
    />
  );

  return (
    <div className="date-range-filter">
      <Grid container spacing={1} alignItems="center">
        <Grid item>
          <Button
            className="button-to-open-calendar"
            variant="outlined"
            onClick={() => setOpenDateRange((prev) => !prev)}
          >
            {ready ? `${dayjs(from).format(SHOWN)} to ${dayjs(to).format(SHOWN)}` : "Select Date Range"}
          </Button>
        </Grid>

        {(typed.from || typed.to) && (
          <Grid item>
            <Tooltip title="Clear Date Filter">
              <IconButton size="large" onClick={clearSelectedDateRange}>
                <ClearIcon />
              </IconButton>
            </Tooltip>
          </Grid>
        )}
      </Grid>

      {openDateRange && (
        <div className="date-range-picker">
          <div className="date-range-typed">
            {dateField("from", "From", from)}
            {dateField("to", "To", to, backwards ? "Before the From date" : "")}
          </div>
          <DateRangePicker
            className="dateRange"
            onChange={handleDateRangeChange}
            ranges={date}
            showSelectionPreview={true}
            showDateDisplay={false}
            direction="horizontal"
            months={2}
            inputRanges={[]}
            staticRanges={[]}
          />

          <Grid
            item
            container
            justifyContent="flex-end"
            sx={{ backgroundColor: "white" }}
          >
            <Button onClick={handleDone} disabled={!ready}>
              Done
            </Button>
            <Button color="error" onClick={clearSelectedDateRange}>
              Clear
            </Button>
          </Grid>
        </div>
      )}
    </div>
  );
}
