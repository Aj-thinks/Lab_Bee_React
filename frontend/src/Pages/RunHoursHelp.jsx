import { useState } from "react";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import dayjs from "dayjs";

// Same limits as LEVELS in Backend/ts1/machines.js
export const LEVELS = [
  { key: "OVER", from: 85, range: "85% and more", meaning: "Almost no free time", color: "#d32f2f" },
  { key: "HIGH", from: 70, range: "70% to 85%", meaning: "Busy most of the time", color: "#f57c00" },
  { key: "GOOD", from: 50, range: "50% to 70%", meaning: "Well used", color: "#388e3c" },
  { key: "MOD", from: 30, range: "30% to 50%", meaning: "Moderately used", color: "#1976d2" },
  { key: "LOW", from: 0, range: "Below 30%", meaning: "Mostly free", color: "#757575" },
];

const day = (d) => (d ? dayjs(d).format("DD MMM YYYY") : "");
const n = (v) => Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 });

/** "12 h running ÷ 720 h in the period × 100 = 1.7%" */
export const sumOf = (chamber, periodHours) => `${n(chamber.busyHours)} h running ÷ ${n(periodHours)} h in the period × 100 = ${chamber.utilizationPercent}%`;

const Section = ({ title, children }) => (
  <Box mb={2.5}>
    <Typography fontWeight={700} color="#003366" gutterBottom>
      {title}
    </Typography>
    {children}
  </Box>
);
const Point = ({ children }) => (
  <Typography component="li" variant="body2" sx={{ mb: 0.5 }}>
    {children}
  </Typography>
);

/** "How is this calculated?": the utilisation in plain words, with a chamber of this page as the example */
export function RunHoursHelp({ ts2, summary, chambers }) {
  const [open, setOpen] = useState(false);
  const range = summary?.dateRange;
  const example = [...(chambers || [])].filter((c) => c.busyHours > 0).sort((a, b) => b.busyHours - a.busyHours)[0];
  return (
    <>
      <Button variant="outlined" size="small" startIcon={<HelpOutlineIcon />} onClick={() => setOpen(true)} sx={{ whiteSpace: "nowrap" }}>
        How is this calculated?
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle fontWeight={700}>
          How the utilization is calculated
          <IconButton aria-label="Close" onClick={() => setOpen(false)} sx={{ position: "absolute", right: 8, top: 8 }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ textAlign: "left" }}>
          <Typography variant="body2" mb={1.5}>
            Utilization tells how much of the time a chamber was running tests.
          </Typography>
          <Box sx={{ bgcolor: "#eef4fa", borderRadius: 1, p: 2, mb: 2.5, textAlign: "center" }}>
            <Typography fontWeight={700}>Utilization % = hours the chamber was running ÷ all hours in the period × 100</Typography>
          </Box>

          {example && range && (
            <Section title={`Example from this page: ${example.name}`}>
              <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
                <Point>
                  The period is {day(range.start)} to {day(range.end)}: {n(range.availableHours)} hours, counting 24 hours a day.
                </Point>
                <Point>
                  {example.name} was running tests for {n(example.busyHours)} of these hours.
                </Point>
                <Point>
                  {n(example.busyHours)} ÷ {n(range.availableHours)} × 100 = <b>{example.utilizationPercent}%</b> (
                  {LEVELS.find((l) => l.key === example.utilizationLevel)?.meaning.toLowerCase()}).
                </Point>
              </Box>
            </Section>
          )}

          <Section title="Where the hours come from">
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              <Point>
                From the <b>{ts2 ? "Actual Test Duration (Hrs)" : "Actual Test Duration"}</b> entered in the {ts2 ? "TS2" : "TS1"} job card, counted from the
                start of the test.
              </Point>
              <Point>
                If no actual duration is entered, the time from the start to the end of the test is used, and the page says for how many tests.
                {ts2 ? " A test without an end uses its planned minutes." : ' The same when the unit is "Test" instead of "Hours".'}
              </Point>
              <Point>Only hours inside the chosen period count, never hours still to come.</Point>
              {ts2 ? (
                <Point>A test without a chamber counts for the chamber in the slot booking of its job card.</Point>
              ) : (
                <Point>Names of the same chamber (TCC-1, TCC-01) are added together. A test on VIB-1 & VIB-2 counts for both.</Point>
              )}
            </Box>
          </Section>

          <Section title="What the levels mean">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Level</TableCell>
                  <TableCell>Utilization</TableCell>
                  <TableCell>Meaning</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {LEVELS.map((l) => (
                  <TableRow key={l.key}>
                    <TableCell>
                      <Chip size="small" label={l.key} sx={{ bgcolor: l.color, color: "#fff", fontWeight: 700 }} />
                    </TableCell>
                    <TableCell>{l.range}</TableCell>
                    <TableCell>{l.meaning}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          <Section title="The other figures">
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              <Point>
                <b>Without a date range</b>, the period starts at the first test or slot booking in Lab Bee. Choose a month or a year for a utilization that tells
                more.
              </Point>
              <Point>
                <b>Total Run Hours</b>: the hours of all tests added up. Two tests in a chamber at the same time add twice here, but only once in the
                utilization, so a chamber can never pass 100%.
              </Point>
              <Point>
                <b>Average Utilization</b>: the utilization of all chambers shown, also idle ones, divided by their number.
              </Point>
              <Point>
                <b>Hours a month</b>: run hours for every 30 days of the period.
              </Point>
              <Point>
                <b>Booked Hours</b>: hours booked in the {ts2 ? "TS2" : "TS1"} slot booking, up to now.
              </Point>
              {!ts2 && (
                <>
                  <Point>
                    <b>Downtime</b>: hours the chamber was broken down, from Breakdowns & Spares.
                  </Point>
                  <Point>
                    <b>Availability %</b>: the share of the period without a breakdown = 100 − downtime ÷ hours in the period × 100.
                  </Point>
                </>
              )}
            </Box>
          </Section>
          <Typography variant="body2" color="text.secondary">
            A period counts 24 hours a day, also nights and Sundays. A chamber used 8 hours every day therefore shows 33%.
          </Typography>
        </DialogContent>
      </Dialog>
    </>
  );
}

const CheckList = ({ tests, total, long }) => (
  <Stack component="ul" sx={{ m: 0, pl: 2.5 }}>
    {tests.map((t) => (
      <Typography component="li" variant="body2" key={t.id}>
        {[t.jc || "No JC number", t.test, t.chamber].filter(Boolean).join(" · ")}:{" "}
        {long ? `${t.hours} h entered, ${t.span} h from start to end` : `${t.hours} h counted`}
      </Typography>
    ))}
    {total > tests.length && <Typography variant="body2">and {total - tests.length} more</Typography>}
  </Stack>
);

/** Tests whose hours should be checked in the job card */
export function HoursToCheck({ summary }) {
  const { noActual = 0, noActualTests = [], tooLong = 0, tooLongTests = [], testsWithoutStart = 0 } = summary || {};
  if (!noActual && !tooLong && !testsWithoutStart) return null;
  const parts = [
    tooLong && `${tooLong} test(s) with more actual hours than between start and end`,
    noActual && `${noActual} test(s) without an actual duration in hours`,
    testsWithoutStart && `${testsWithoutStart} test(s) without a start date`,
  ].filter(Boolean);
  return (
    <Accordion disableGutters variant="outlined" sx={{ mb: 3, bgcolor: "#fff8e6" }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ textAlign: "left" }}>
        <Typography variant="body2">
          <b>Check in the job cards:</b> {parts.join(", ")}
        </Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ textAlign: "left" }}>
        {tooLong > 0 && (
          <Box mb={2}>
            <Typography variant="body2" fontWeight={700}>
              The actual duration is longer than from start to end. It is counted as entered; correct it if it is a typing mistake.
            </Typography>
            <CheckList tests={tooLongTests} total={tooLong} long />
          </Box>
        )}
        {noActual > 0 && (
          <Box mb={2}>
            <Typography variant="body2" fontWeight={700}>
              No actual duration in hours is entered, so the time from start to end is counted.
            </Typography>
            <CheckList tests={noActualTests} total={noActual} />
          </Box>
        )}
        {testsWithoutStart > 0 && (
          <Alert severity="info" sx={{ py: 0 }}>
            {testsWithoutStart} test(s) have an actual duration but no start date, so they can't be placed in a period and are not counted.
          </Alert>
        )}
      </AccordionDetails>
    </Accordion>
  );
}
