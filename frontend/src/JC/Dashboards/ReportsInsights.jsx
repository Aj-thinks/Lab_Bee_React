import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Chip, Grid, Paper, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { DashboardFilters, HBars, PagedTable, Panel, SectionTitle, Shell, Tiles, Trend, WideTable, daysText, hoursText, pctText, useDashboard } from "./dashboardParts";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One step on the way to the customer: how many reports are there, who acts, and what is late
function StepCard({ step, onClick }) {
  return (
    <Paper
      variant="outlined"
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        p: 1.5,
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        textAlign: "left",
        font: "inherit",
        cursor: "pointer",
        bgcolor: "background.paper",
        borderColor: step.overdue ? "error.light" : "divider",
        "&:hover, &:focus-visible": { borderColor: "primary.main", bgcolor: "#f3f8ff" },
      }}
    >
      <Typography variant="subtitle2" color="#003366" lineHeight={1.25}>
        {step.name}
      </Typography>
      <Typography fontWeight={700} sx={{ fontSize: "1.9rem", lineHeight: 1.25, color: step.count ? "#003366" : "text.disabled" }}>
        {step.count}
      </Typography>
      <Box sx={{ minHeight: 22 }}>
        {step.overdue > 0 ? (
          <Box display="flex" alignItems="center" gap={0.5}>
            <WarningAmberIcon color="error" sx={{ fontSize: 17 }} />
            <Typography variant="caption" color="error.main" fontWeight={600}>
              {step.overdue} overdue
            </Typography>
          </Box>
        ) : (
          step.count > 0 && (
            <Typography variant="caption" color="text.secondary">
              Oldest: {step.oldest_days ? daysText(step.oldest_days) : "today"}
            </Typography>
          )
        )}
      </Box>
      <Typography variant="caption" color="text.secondary" lineHeight={1.35} mt={0.5}>
        <b>{step.who}</b>: {step.todo}
      </Typography>
    </Paper>
  );
}

/**
 * TS1 Reports dashboard, top to bottom: where every open report is now and who has to act, the
 * ones waiting longest, the last 24 hours, then how a chosen period went.
 */
export default function ReportsInsights() {
  const navigate = useNavigate();
  const board = useDashboard("/api/ts1/dashboards/reports");
  const d = board.data;
  // the Reports page with the same reports that were counted (every date)
  const toBoard = (filters = {}) => navigate(`/ts1_reports?${new URLSearchParams({ tab: "progress", all: "1", ...filters })}`);

  const speed = d && [
    ["Test finished → first draft made", d.period.median_hours.prepare, d.period.due_days.prepare],
    ["Sent for review → approved", d.period.median_hours.review, d.period.due_days.review],
    ["Reviewed → sent to the customer", d.period.median_hours.send, d.period.due_days.send],
    ["Sent to the customer → accepted", d.period.median_hours.customer, d.period.due_days.customer],
    ["Test finished → final issued (all steps)", d.period.median_hours.total, null],
  ];

  return (
    <Shell
      title="Reports Dashboard"
      note="TS1 test reports: where they are, who has to act, and how long they take"
      searchPlaceholder="Search JC number, customer, test, report no.…"
      backTo="/ts1_reports"
      backLabel="Reports"
      periodInside
      board={board}
    >
      {d && (
        <>
          {board.query && (
            <Typography variant="body2" color="text.secondary">
              Everything below is only for reports matching <b>“{board.query}”</b>.
            </Typography>
          )}
          <SectionTitle note="Today's figures, each report counted once, in the order the work is done. Click a box to see its reports.">Where the reports are now</SectionTitle>
          <Alert
            severity={d.now.overdue ? "warning" : "success"}
            sx={{ mb: 1.5, alignItems: "center" }}
            action={
              d.now.overdue > 0 && (
                <Button size="small" color="inherit" onClick={() => toBoard({ overdue: "1" })}>
                  Show the overdue
                </Button>
              )
            }
          >
            <b>{plural(d.now.open, "open report")}</b>: {d.now.with_us} with the lab, {d.now.with_customer} with customers.{" "}
            {d.now.overdue ? `${plural(d.now.overdue, "report is", "reports are")} past the due date.` : "None is past its due date."}
            {d.now.on_hold > 0 && ` ${d.now.on_hold} more on hold (Hold Report), not counted.`}
          </Alert>
          <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(3, 1fr)", md: "repeat(4, 1fr)", lg: "repeat(7, 1fr)" } }}>
            {d.now.steps.map((s) => (
              <StepCard key={s.key} step={s} onClick={() => toBoard({ stage: s.stages.join(","), ...(s.waits ? { waits: s.waits } : {}) })} />
            ))}
          </Box>
          {d.now.final_not_sent > 0 && (
            <Alert
              severity="info"
              sx={{ mt: 1, alignItems: "center" }}
              action={
                <Button size="small" color="inherit" onClick={() => toBoard({ tab: "issued" })}>
                  Show issued reports
                </Button>
              }
            >
              {plural(d.now.final_not_sent, "final report is", "final reports are")} issued but not marked “Final sent to the customer”. Send them, or mark them if
              they were sent.
            </Alert>
          )}

          <SectionTitle note="Reports the lab has to act on (not those with the customer). Click one to open it.">Waiting longest</SectionTitle>
          <Grid container spacing={1}>
            <Grid item xs={12} md={8}>
              <Panel title="Oldest first" note="Days since the report reached its present step">
                <PagedTable
                  rows={d.oldest}
                  minWidth={640}
                  rowKey={(r) => r.testDetailId}
                  onRowClick={(r) => navigate(`/ts1_reports?tab=progress&all=1&open=${r.testDetailId}`)}
                  columns={[
                    { label: "Job card", render: (r) => <span style={{ whiteSpace: "nowrap" }}>{r.jcNumber}</span> },
                    { label: "Customer", field: "company" },
                    { label: "Test", field: "testName" },
                    { label: "Stage", field: "stage" },
                    { label: "Who has to act", field: "waits" },
                    { label: "Waiting", align: "right", render: (r) => (r.overdue ? <Chip size="small" color="error" label={`${daysText(r.days)} · overdue`} /> : daysText(r.days)) },
                  ]}
                />
              </Panel>
            </Grid>
            {/* two panels under each other, together as high as the table beside them */}
            <Grid item xs={12} md={4} sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <Box>
                <Panel title="How long they have waited">
                  <HBars data={d.now.ageing} name="Reports" />
                </Panel>
              </Box>
              <Box flex={1}>
                <Panel title="Open reports by customer">
                  <PagedTable
                    rows={d.customers}
                    minWidth={240}
                    perPage={5}
                    rowKey={(c) => c.company}
                    columns={[
                      { label: "Customer", field: "company" },
                      { label: "Open", field: "pending", align: "right" },
                      { label: "Overdue", field: "overdue", align: "right" },
                    ]}
                  />
                </Panel>
              </Box>
            </Grid>
          </Grid>

          <SectionTitle>Done in the last 24 hours</SectionTitle>
          <Tiles
            items={[
              { label: "Tests finished", value: d.last24.tests_ended, hint: "Tests marked No report (R&D) are not counted" },
              { label: "Drafts made", value: d.last24.drafts_made, hint: "New draft versions; updating the same version is not counted again" },
              { label: "Reviews done", value: d.last24.reviewed + d.last24.returned, hint: `${d.last24.reviewed} approved or skipped, ${d.last24.returned} returned for changes` },
              { label: "Drafts sent to customers", value: d.last24.drafts_sent },
              { label: "Customers accepted", value: d.last24.accepted },
              { label: "Finals issued", value: d.last24.finals_issued, hint: `${plural(d.last24.finals_sent, "final")} marked as sent to the customer` },
            ]}
          />

          <SectionTitle note="Choose the period here. It changes only this part of the page, and the Excel export.">How a period went: {board.periodLabel}</SectionTitle>
          <DashboardFilters board={board} only="period" />
          <Tiles
            items={[
              { label: "Drafts made", value: d.period.drafts_made, hint: "New draft versions; updating the same version is not counted again" },
              { label: "Drafts sent to customers", value: d.period.drafts_sent },
              { label: "Finals issued", value: d.period.finals_issued, hint: "With re-issues and amended reports" },
              {
                label: `Sent on time (of ${d.period.timed.sent})`,
                value: pctText(d.period.on_time_pct),
                hint: `Of ${plural(d.period.timed.sent, "report")} first sent in the period: sent within ${d.period.allowed_days} days of the last test finishing`,
              },
              {
                label: `Returned by the reviewer (of ${d.period.timed.reviewed})`,
                value: pctText(d.period.return_pct),
                hint: `Of ${plural(d.period.timed.reviewed, "report")} reviewed in the period. ${plural(d.period.review_skipped, "review")} skipped`,
              },
              { label: `Customer asked changes (of ${d.period.timed.customer})`, value: pctText(d.period.changes_pct), hint: `Of ${plural(d.period.timed.customer, "report")} whose draft was sent in the period` },
            ]}
          />
          <Grid container spacing={1} mt={0}>
            <Grid item xs={12} md={6}>
              <Panel title="Sent and issued over time">
                <Trend data={d.trend} first="Drafts sent to customers" second="Finals issued" />
              </Panel>
            </Grid>
            <Grid item xs={12} md={6}>
              <Panel title="How long each step takes" note="Usual time: half of the reports were faster, half slower. Allowed: Reports > Settings > Teams & due dates">
                <WideTable minWidth={360}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Step</TableCell>
                      <TableCell align="right">Usual time</TableCell>
                      <TableCell align="right">Allowed</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {speed.map(([label, hours, allowed]) => {
                      const late = hours != null && allowed && hours > allowed * 24;
                      return (
                        <TableRow key={label}>
                          <TableCell>{label}</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: "nowrap", ...(late ? { color: "error.main", fontWeight: 600 } : {}) }}>
                            {hours != null && hours < 1 ? "under 1 h" : hoursText(hours)}
                            {late ? " · late" : ""}
                          </TableCell>
                          <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                            {allowed ? daysText(allowed) : "–"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </WideTable>
              </Panel>
            </Grid>
            <Grid item xs={12}>
              <Panel title="Who did what">
                <PagedTable
                  rows={d.people}
                  minWidth={420}
                  perPage={5}
                  rowKey={(p) => p.name}
                  columns={[
                    { label: "Person", field: "name" },
                    { label: "Drafts made", field: "drafts", align: "right" },
                    { label: "Reviews done", field: "reviews", align: "right" },
                    { label: "Sent to customers", field: "sent", align: "right" },
                  ]}
                />
              </Panel>
            </Grid>
          </Grid>
        </>
      )}
    </Shell>
  );
}
